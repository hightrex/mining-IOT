export const MAX_MQTT_PACKET_SIZE = 65_536;

export function encodeString(str: string): Buffer {
  const buf = Buffer.from(str, "utf-8");
  if (buf.length > 0xffff) {
    throw new RangeError("MQTT string exceeds 65535 UTF-8 bytes");
  }
  const len = Buffer.alloc(2);
  len.writeUInt16BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

export function encodeRemainingLength(length: number): Buffer {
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

export function buildPublishPacket(
  topic: string,
  payload: string,
  options: { retain?: boolean; qos?: 0 | 1; packetId?: number } = {}
): Buffer {
  const qos = options.qos ?? 0;
  const retainBit = options.retain ? 0x01 : 0x00;
  const parts: Buffer[] = [encodeString(topic)];

  if (qos === 1) {
    const packetId = options.packetId;
    if (!Number.isInteger(packetId) || packetId! < 1 || packetId! > 0xffff) {
      throw new RangeError("QoS 1 PUBLISH requires a packetId in 1..65535");
    }
    const idBuf = Buffer.alloc(2);
    idBuf.writeUInt16BE(packetId!, 0);
    parts.push(idBuf);
  }

  parts.push(Buffer.from(payload, "utf-8"));
  const headerByte = (qos === 1 ? 0x32 : 0x30) | retainBit;
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([headerByte]), encodeRemainingLength(body.length), body]);
}

export function buildDisconnectPacket(): Buffer {
  return Buffer.from([0xe0, 0x00]);
}

export function decodeMqttPackets(
  buffer: Buffer,
  maxPacketSize = MAX_MQTT_PACKET_SIZE
): {
  packets: Array<{ type: number; flags: number; body: Buffer }>;
  remaining: Buffer;
  error?: string;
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
    let varintBytes = 0;
    let incomplete = false;

    do {
      if (pos >= buffer.length) {
        incomplete = true;
        break;
      }
      encodedByte = buffer[pos++]!;
      varintBytes++;
      if (varintBytes === 4 && (encodedByte & 128) !== 0) {
        return {
          packets,
          remaining: Buffer.alloc(0),
          error: "malformed remaining length",
        };
      }
      remainingLength += (encodedByte & 127) * multiplier;
      multiplier *= 128;
    } while ((encodedByte & 128) !== 0);

    if (remainingLength > maxPacketSize) {
      return {
        packets,
        remaining: Buffer.alloc(0),
        error: "packet exceeds max size",
      };
    }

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

function extractDeviceIdBySuffix(topic: string, suffix: string): string | null {
  if (!topic || topic.includes("+") || topic.includes("#") || topic.includes("\0")) {
    return null;
  }
  const parts = topic.split("/");
  if (parts.some((p) => p.length === 0)) return null;
  if (parts.length >= 3 && parts[parts.length - 1] === suffix) {
    return parts[parts.length - 2] ?? null;
  }
  return null;
}

export function extractStatusDeviceId(topic: string): string | null {
  // Matches "<prefix>/<deviceId>/status" (default: "mine/<deviceId>/status")
  return extractDeviceIdBySuffix(topic, "status");
}

export function extractTelemetryDeviceId(topic: string): string | null {
  // Matches "<prefix>/<deviceId>/telemetry" (default: "mine/<deviceId>/telemetry")
  return extractDeviceIdBySuffix(topic, "telemetry");
}
