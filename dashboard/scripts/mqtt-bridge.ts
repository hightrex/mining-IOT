/**
 * mqtt-bridge.ts
 * --------------
 * Zero-dependency MQTT 3.1.1 subscriber bridge that connects to an MQTT broker
 * (e.g., local Mosquitto on port 1883), subscribes to `mine/+/telemetry`, and
 * forwards incoming JSON batches to POST /api/ingest.
 *
 * Useful when moving beyond HTTP polling to persistent MQTT connections with
 * QoS 1 delivery and Last Will & Testament (LWT).
 *
 * Usage:
 *   npm run mqtt-bridge
 *   MQTT_HOST=127.0.0.1 MQTT_PORT=1883 MQTT_TOPIC=mine/+/telemetry npm run mqtt-bridge
 */
import net from "net";
import fs from "fs";
import path from "path";

function loadEnvLocal(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const content = fs.readFileSync(envPath, "utf-8");
  const vars: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    const key = match?.[1];
    const value = match?.[2];
    if (key && value !== undefined) vars[key] = value.trim();
  }
  return vars;
}

function encodeString(str: string): Buffer {
  const buf = Buffer.from(str, "utf-8");
  const len = Buffer.alloc(2);
  len.writeUInt16BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function encodeRemainingLength(length: number): Buffer {
  const bytes: number[] = [];
  let x = length;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return Buffer.from(bytes);
}

export function buildConnectPacket(clientId: string): Buffer {
  const variableHeader = Buffer.concat([
    encodeString("MQTT"),
    Buffer.from([0x04, 0x02, 0x00, 30]), // protocol level 4 (3.1.1), clean session, keepalive 30s
  ]);
  const payload = encodeString(clientId);
  const body = Buffer.concat([variableHeader, payload]);
  return Buffer.concat([Buffer.from([0x10]), encodeRemainingLength(body.length), body]);
}

export function buildSubscribePacket(packetId: number, topic: string): Buffer {
  const idBuf = Buffer.alloc(2);
  idBuf.writeUInt16BE(packetId, 0);
  const body = Buffer.concat([idBuf, encodeString(topic), Buffer.from([0x01])]);
  return Buffer.concat([Buffer.from([0x82]), encodeRemainingLength(body.length), body]);
}

export function buildPubackPacket(packetId: number): Buffer {
  const buf = Buffer.alloc(4);
  buf[0] = 0x40;
  buf[1] = 0x02;
  buf.writeUInt16BE(packetId, 2);
  return buf;
}

export function decodeMqttPackets(buffer: Buffer): {
  packets: Array<{ type: number; flags: number; body: Buffer }>;
  remaining: Buffer;
} {
  const packets: Array<{ type: number; flags: number; body: Buffer }> = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset]!;
    const type = firstByte >> 4;
    const flags = firstByte & 0x0f;

    let multiplier = 1;
    let remainingLength = 0;
    let pos = offset + 1;
    let encodedByte = 0;
    let incomplete = false;

    do {
      if (pos >= buffer.length) {
        incomplete = true;
        break;
      }
      encodedByte = buffer[pos++]!;
      remainingLength += (encodedByte & 127) * multiplier;
      multiplier *= 128;
    } while ((encodedByte & 128) !== 0);

    if (incomplete || pos + remainingLength > buffer.length) {
      break;
    }

    const body = buffer.subarray(pos, pos + remainingLength);
    packets.push({ type, flags, body });
    offset = pos + remainingLength;
  }

  return { packets, remaining: buffer.subarray(offset) };
}

export function parsePublishBody(
  flags: number,
  body: Buffer
): { topic: string; payload: string; packetId?: number } | null {
  if (body.length < 2) return null;
  const topicLen = body.readUInt16BE(0);
  if (2 + topicLen > body.length) return null;
  const topic = body.subarray(2, 2 + topicLen).toString("utf-8");
  let cursor = 2 + topicLen;

  const qos = (flags >> 1) & 0x03;
  let packetId: number | undefined;
  if (qos > 0) {
    if (cursor + 2 > body.length) return null;
    packetId = body.readUInt16BE(cursor);
    cursor += 2;
  }

  const payload = body.subarray(cursor).toString("utf-8");
  return { topic, payload, packetId };
}

async function forwardToIngest(ingestUrl: string, apiKey: string, payloadJson: string) {
  try {
    const res = await fetch(ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: payloadJson,
    });
    if (!res.ok) {
      console.error(`Ingest error (${res.status}):`, await res.text().catch(() => ""));
    }
  } catch (err) {
    console.error("Failed to reach ingest endpoint:", err instanceof Error ? err.message : err);
  }
}

function startBridge() {
  const env = loadEnvLocal();
  const apiKey = process.env.INGEST_API_KEY ?? env.INGEST_API_KEY;
  const ingestUrl = process.env.INGEST_URL ?? "http://localhost:3000/api/ingest";
  const host = process.env.MQTT_HOST ?? "127.0.0.1";
  const port = Number(process.env.MQTT_PORT ?? 1883);
  const topic = process.env.MQTT_TOPIC ?? "mine/+/telemetry";

  if (!apiKey) {
    console.error("INGEST_API_KEY not found in .env.local.");
    process.exit(1);
  }

  const client = net.createConnection({ host, port }, () => {
    console.log(`Connected to MQTT broker ${host}:${port}, authenticating...`);
    client.write(buildConnectPacket(`mine-dashboard-${process.pid}`));
  });

  let rxBuffer = Buffer.alloc(0);
  const pingTimer = setInterval(() => {
    if (!client.destroyed) client.write(Buffer.from([0xc0, 0x00])); // PINGREQ
  }, 20_000);

  client.on("data", (chunk) => {
    rxBuffer = Buffer.concat([rxBuffer, chunk]);
    const { packets, remaining } = decodeMqttPackets(rxBuffer);
    rxBuffer = Buffer.from(remaining);

    for (const pkt of packets) {
      if (pkt.type === 2) {
        // CONNACK
        console.log(`MQTT CONNACK received — subscribing to "${topic}"`);
        client.write(buildSubscribePacket(1, topic));
      } else if (pkt.type === 3) {
        // PUBLISH
        const msg = parsePublishBody(pkt.flags, pkt.body);
        if (!msg) continue;
        if (msg.packetId !== undefined) {
          client.write(buildPubackPacket(msg.packetId));
        }
        console.log(`[MQTT ${msg.topic}] forwarding batch`);
        void forwardToIngest(ingestUrl, apiKey, msg.payload);
      }
    }
  });

  client.on("error", (err) => {
    clearInterval(pingTimer);
    console.error(`MQTT broker connection error (${host}:${port}):`, err.message);
    console.error("Start Mosquitto locally (sudo systemctl start mosquitto) or set MQTT_HOST.");
    process.exit(1);
  });

  client.on("close", () => {
    clearInterval(pingTimer);
    console.log("MQTT connection closed.");
  });
}

if (require.main === module) {
  startBridge();
}
