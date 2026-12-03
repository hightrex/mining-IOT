/**
 * mqtt-bridge.ts
 * --------------
 * Zero-dependency MQTT 3.1.1 subscriber bridge that connects to an MQTT broker
 * (e.g., local Mosquitto on port 1883), subscribes to telemetry and LWT status
 * topics (`mine/+/telemetry` and `mine/+/status`), and forwards them to the
 * Next.js dashboard API (/api/ingest and /api/devices/status).
 *
 * Includes automatic exponential-backoff reconnect, keepalive watchdog, and
 * optional MQTT username/password authentication.
 *
 * Usage:
 *   npm run mqtt-bridge
 *   MQTT_HOST=127.0.0.1 MQTT_PORT=1883 npm run mqtt-bridge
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

export function buildConnectPacket(
  clientId: string,
  username?: string,
  password?: string,
  keepaliveSec = 30
): Buffer {
  let connectFlags = 0x02; // Clean Session
  const payloadParts: Buffer[] = [encodeString(clientId)];

  if (username) {
    connectFlags |= 0x80;
    payloadParts.push(encodeString(username));
    if (password !== undefined) {
      connectFlags |= 0x40;
      payloadParts.push(encodeString(password));
    }
  }

  const keepaliveHi = (keepaliveSec >> 8) & 0xff;
  const keepaliveLo = keepaliveSec & 0xff;

  const variableHeader = Buffer.concat([
    encodeString("MQTT"),
    Buffer.from([0x04, connectFlags, keepaliveHi, keepaliveLo]),
  ]);
  const payload = Buffer.concat(payloadParts);
  const body = Buffer.concat([variableHeader, payload]);
  return Buffer.concat([Buffer.from([0x10]), encodeRemainingLength(body.length), body]);
}

export function buildSubscribePacket(
  packetId: number,
  topics: string | string[]
): Buffer {
  const topicList = Array.isArray(topics) ? topics : [topics];
  const idBuf = Buffer.alloc(2);
  idBuf.writeUInt16BE(packetId, 0);
  const topicEntries = topicList.flatMap((t) => [encodeString(t), Buffer.from([0x01])]);
  const body = Buffer.concat([idBuf, ...topicEntries]);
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

export function extractStatusDeviceId(topic: string): string | null {
  // Matches "<prefix>/<deviceId>/status" (default: "mine/<deviceId>/status")
  const parts = topic.split("/").filter(Boolean);
  if (parts.length >= 3 && parts[parts.length - 1] === "status") {
    return parts[parts.length - 2] ?? null;
  }
  return null;
}

async function postJson(
  url: string,
  apiKey: string,
  body: string
): Promise<void> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body,
    });
    if (!res.ok) {
      console.error(`API error (${res.status} @ ${url}):`, await res.text().catch(() => ""));
    }
  } catch (err) {
    console.error(
      `Failed to reach ${url}:`,
      err instanceof Error ? err.message : err
    );
  }
}

export interface BridgeConfig {
  host?: string;
  port?: number;
  telemetryTopic?: string;
  statusTopic?: string;
  ingestUrl?: string;
  statusUrl?: string;
  apiKey?: string;
  username?: string;
  password?: string;
  keepaliveSec?: number;
}

export function startBridge(overrides: BridgeConfig = {}): { stop: () => void } {
  const env = loadEnvLocal();
  const apiKey = overrides.apiKey ?? process.env.INGEST_API_KEY ?? env.INGEST_API_KEY;
  const ingestUrl =
    overrides.ingestUrl ?? process.env.INGEST_URL ?? "http://localhost:3000/api/ingest";
  const statusUrl =
    overrides.statusUrl ??
    process.env.STATUS_URL ??
    ingestUrl.replace(/\/api\/ingest\/?$/, "/api/devices/status");
  const host = overrides.host ?? process.env.MQTT_HOST ?? "127.0.0.1";
  const port = overrides.port ?? Number(process.env.MQTT_PORT ?? 1883);
  const telemetryTopic =
    overrides.telemetryTopic ?? process.env.MQTT_TOPIC ?? "mine/+/telemetry";
  const statusTopic =
    overrides.statusTopic ?? process.env.MQTT_STATUS_TOPIC ?? "mine/+/status";
  const username = overrides.username ?? process.env.MQTT_USERNAME ?? env.MQTT_USERNAME;
  const password = overrides.password ?? process.env.MQTT_PASSWORD ?? env.MQTT_PASSWORD;
  const keepaliveSec = overrides.keepaliveSec ?? 30;

  if (!apiKey) {
    console.error("INGEST_API_KEY not found in .env.local.");
    process.exit(1);
  }
  const resolvedApiKey: string = apiKey;

  let stopped = false;
  let backoffMs = 1000;
  let activeSocket: net.Socket | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    const waitMs = backoffMs;
    backoffMs = Math.min(backoffMs * 2, 30_000);
    console.log(`Reconnecting to MQTT broker in ${(waitMs / 1000).toFixed(0)}s...`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, waitMs);
  }

  function connect() {
    if (stopped) return;

    const client = net.createConnection({ host, port }, () => {
      console.log(`Connected to MQTT broker ${host}:${port}, sending CONNECT...`);
      client.write(
        buildConnectPacket(
          `mine-dashboard-${process.pid}`,
          username,
          password,
          keepaliveSec
        )
      );
    });
    activeSocket = client;

    let rxBuffer = Buffer.alloc(0);
    let awaitingPingResp = false;

    const pingIntervalMs = Math.max(2000, Math.floor((keepaliveSec * 1000) * 0.65));
    const pingTimer = setInterval(() => {
      if (client.destroyed) return;
      if (awaitingPingResp) {
        console.warn("MQTT keepalive timeout (no PINGRESP) — resetting socket.");
        client.destroy();
        return;
      }
      awaitingPingResp = true;
      client.write(Buffer.from([0xc0, 0x00])); // PINGREQ
    }, pingIntervalMs);

    client.on("data", (chunk) => {
      rxBuffer = Buffer.concat([rxBuffer, chunk]);
      const { packets, remaining } = decodeMqttPackets(rxBuffer);
      rxBuffer = Buffer.from(remaining);

      for (const pkt of packets) {
        if (pkt.type === 2) {
          // CONNACK
          const returnCode = pkt.body[1] ?? 0;
          if (returnCode !== 0) {
            console.error(`MQTT CONNACK refused (code ${returnCode}).`);
            client.destroy();
            return;
          }
          backoffMs = 1000;
          console.log(
            `MQTT CONNACK OK — subscribing to "${telemetryTopic}" & "${statusTopic}"`
          );
          client.write(buildSubscribePacket(1, [telemetryTopic, statusTopic]));
        } else if (pkt.type === 13) {
          // PINGRESP
          awaitingPingResp = false;
        } else if (pkt.type === 3) {
          // PUBLISH
          const msg = parsePublishBody(pkt.flags, pkt.body);
          if (!msg) continue;
          if (msg.packetId !== undefined) {
            client.write(buildPubackPacket(msg.packetId));
          }

          const statusDeviceId = extractStatusDeviceId(msg.topic);
          if (statusDeviceId) {
            const state = msg.payload.trim().toLowerCase();
            if (state === "offline" || state === "online") {
              console.log(`[MQTT LWT ${msg.topic}] ${statusDeviceId} -> ${state}`);
              void postJson(
                statusUrl,
                resolvedApiKey,
                JSON.stringify({
                  device_id: statusDeviceId,
                  status: state,
                  reason: state === "offline" ? "MQTT LWT disconnect" : "MQTT online",
                })
              );
            }
            continue;
          }

          console.log(`[MQTT ${msg.topic}] forwarding batch`);
          void postJson(ingestUrl, resolvedApiKey, msg.payload);
        }
      }
    });

    client.on("error", (err) => {
      console.error(`MQTT socket error (${host}:${port}):`, err.message);
    });

    client.on("close", () => {
      clearInterval(pingTimer);
      if (activeSocket === client) activeSocket = null;
      if (!stopped) {
        console.log("MQTT connection closed.");
        scheduleReconnect();
      }
    });
  }

  connect();

  return {
    stop: () => {
      stopped = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (activeSocket && !activeSocket.destroyed) {
        activeSocket.end();
        activeSocket.destroy();
      }
    },
  };
}

if (require.main === module) {
  startBridge();
}
