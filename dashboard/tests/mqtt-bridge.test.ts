import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import {
  buildConnectPacket,
  buildPubackPacket,
  buildSubscribePacket,
  decodeMqttPackets,
  extractStatusDeviceId,
  extractTelemetryDeviceId,
  parsePublishBody,
  validateAndBindTelemetryPayload,
} from "../scripts/mqtt-bridge";
import {
  buildThresholdConfigMessages,
  publishRetainedMessages,
} from "../lib/mqttPublisher";
import { encodeString } from "../lib/mqttCodec";

test("buildConnectPacket encodes clientId and optional credentials", () => {
  const anon = buildConnectPacket("node-1", undefined, undefined, 30);
  assert.equal(anon[0], 0x10);
  assert.ok(anon.includes(Buffer.from("MQTT")));
  assert.ok(anon.includes(Buffer.from("node-1")));

  const authed = buildConnectPacket("node-2", "miner", "secret", 45);
  const { packets } = decodeMqttPackets(authed);
  assert.equal(packets.length, 1);
  assert.equal(packets[0]?.type, 1);
  // Connect flags byte is at offset 7 after 2-byte "MQTT" length + "MQTT" + protocol level (0x04)
  assert.equal(packets[0]?.body[7], 0xc2); // username + password + clean session
});

test("buildSubscribePacket & buildPubackPacket encode valid MQTT 3.1.1 packets", () => {
  const sub = buildSubscribePacket(7, ["mine/+/telemetry", "mine/+/status"]);
  const { packets } = decodeMqttPackets(sub);
  assert.equal(packets.length, 1);
  assert.equal(packets[0]?.type, 8);
  assert.equal(packets[0]?.body.readUInt16BE(0), 7);

  const puback = buildPubackPacket(42);
  assert.deepEqual(puback, Buffer.from([0x40, 0x02, 0x00, 0x2a]));
});

test("decodeMqttPackets handles fragmented TCP chunks and multi-packet frames", () => {
  const topic = "mine/esp32-01/telemetry";
  const payload = JSON.stringify({
    device_id: "esp32-01",
    readings: [{ sensor_type: "temperature", value: 27.5, unit: "C" }],
  });

  const topicBuf = Buffer.from(topic, "utf-8");
  const topicLen = Buffer.alloc(2);
  topicLen.writeUInt16BE(topicBuf.length, 0);

  const packetId = Buffer.alloc(2);
  packetId.writeUInt16BE(99, 0);

  const body = Buffer.concat([topicLen, topicBuf, packetId, Buffer.from(payload, "utf-8")]);
  // Remaining length > 127 tests multi-byte varint encoding/decoding
  const remLen =
    body.length < 128
      ? Buffer.from([body.length])
      : Buffer.from([(body.length % 128) | 0x80, Math.floor(body.length / 128)]);
  const qos1Publish = Buffer.concat([Buffer.from([0x32]), remLen, body]);

  const splitAt = 12;
  const first = decodeMqttPackets(qos1Publish.subarray(0, splitAt));
  assert.equal(first.packets.length, 0);
  assert.equal(first.remaining.length, splitAt);

  const second = decodeMqttPackets(
    Buffer.concat([first.remaining, qos1Publish.subarray(splitAt), Buffer.from([0xd0, 0x00])])
  );
  assert.equal(second.remaining.length, 0);
  assert.equal(second.packets.length, 2);
  assert.equal(second.packets[0]?.type, 3);
  assert.equal(second.packets[1]?.type, 13); // PINGRESP

  const parsed = parsePublishBody(second.packets[0]!.flags, second.packets[0]!.body);
  assert.deepEqual(parsed, { topic, payload, packetId: 99 });
});

test("extractStatusDeviceId and extractTelemetryDeviceId enforce strict topic segments", () => {
  assert.equal(extractStatusDeviceId("mine/esp32-mine-01/status"), "esp32-mine-01");
  assert.equal(extractStatusDeviceId("mine/esp32-mine-01/telemetry"), null);
  assert.equal(extractStatusDeviceId("mine//status"), null);
  assert.equal(extractStatusDeviceId("mine/+/status"), null);
  assert.equal(extractStatusDeviceId("status"), null);

  assert.equal(extractTelemetryDeviceId("mine/esp32-mine-01/telemetry"), "esp32-mine-01");
  assert.equal(extractTelemetryDeviceId("mine//telemetry"), null);
  assert.equal(extractTelemetryDeviceId("mine/#/telemetry"), null);
  assert.equal(extractTelemetryDeviceId("mine/esp32-mine-01/status"), null);
});

test("validateAndBindTelemetryPayload binds topic device_id and rejects spoofed payloads", () => {
  const matching = validateAndBindTelemetryPayload(
    "mine/esp32-01/telemetry",
    JSON.stringify({
      device_id: "esp32-01",
      readings: [{ sensor_type: "temperature", value: 26.5, unit: "C" }],
    })
  );
  assert.equal(matching.ok, true);
  if (matching.ok) {
    assert.equal(matching.deviceId, "esp32-01");
    assert.equal(JSON.parse(matching.payload).device_id, "esp32-01");
  }

  const omitted = validateAndBindTelemetryPayload(
    "mine/esp32-02/telemetry",
    JSON.stringify({
      readings: [{ sensor_type: "temperature", value: 25.0, unit: "C" }],
    })
  );
  assert.equal(omitted.ok, true);
  if (omitted.ok) {
    assert.equal(JSON.parse(omitted.payload).device_id, "esp32-02");
  }

  const spoofed = validateAndBindTelemetryPayload(
    "mine/esp32-01/telemetry",
    JSON.stringify({
      device_id: "esp32-victim",
      readings: [{ sensor_type: "temperature", value: 99, unit: "C" }],
    })
  );
  assert.equal(spoofed.ok, false);

  const reserved = validateAndBindTelemetryPayload(
    "mine/__proto__/telemetry",
    JSON.stringify({ readings: [{ sensor_type: "temperature", value: 20, unit: "C" }] })
  );
  assert.equal(reserved.ok, false);

  const badJson = validateAndBindTelemetryPayload("mine/esp32-01/telemetry", "{bad");
  assert.equal(badJson.ok, false);
});

test("buildThresholdConfigMessages and publishRetainedMessages deliver retained MQTT config", async () => {
  const messages = buildThresholdConfigMessages(
    { temperature: { enabled: true, op: "gte", value: 45, hysteresis: 2, debounceCount: 3 } },
    { "esp32-01": { temperature: { enabled: true, op: "gte", value: 55, hysteresis: 1, debounceCount: 2 } } },
    "esp32-cleared"
  );

  assert.equal(messages.length, 3);
  assert.equal(messages[0]?.topic, "mine/config/thresholds");
  assert.equal(messages[1]?.topic, "mine/esp32-01/config");
  assert.equal(messages[2]?.topic, "mine/esp32-cleared/config");
  assert.equal(messages[2]?.payload, "");

  const received: Array<{ topic: string; payload: string; retain: boolean }> = [];
  const server = net.createServer((socket) => {
    let rx = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const { packets, remaining } = decodeMqttPackets(rx);
      rx = Buffer.from(remaining);
      for (const pkt of packets) {
        if (pkt.type === 1) {
          // CONNACK: session present=0, rc=0
          socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
        } else if (pkt.type === 3) {
          const pub = parsePublishBody(pkt.flags, pkt.body);
          if (pub) {
            received.push({
              topic: pub.topic,
              payload: pub.payload,
              retain: (pkt.flags & 0x01) === 1,
            });
            if (pub.packetId !== undefined) {
              socket.write(buildPubackPacket(pub.packetId));
            }
          }
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as net.AddressInfo;

  try {
    const res = await publishRetainedMessages(messages, {
      host: "127.0.0.1",
      port: addr.port,
      timeoutMs: 1500,
    });
    assert.equal(res.published, true);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(received.length, 3);
    assert.ok(received.every((m) => m.retain));
    const parsedGlobal = JSON.parse(received[0]!.payload);
    assert.equal(parsedGlobal.rules.temperature.hysteresis, 2);
    assert.equal(parsedGlobal.rules.temperature.debounce, 3);
  } finally {
    server.close();
  }
});

test("decodeMqttPackets rejects >4-byte varint and oversized frames; encodeString guards length", () => {
  // 5 continuation bytes -> malformed remaining length (must not leave buffer unconsumed)
  const badVarint = Buffer.from([0x30, 0x80, 0x80, 0x80, 0x80, 0x01]);
  const resVarint = decodeMqttPackets(badVarint);
  assert.equal(resVarint.error, "malformed remaining length");
  assert.equal(resVarint.remaining.length, 0);

  // Valid 2-byte remaining length exceeding custom maxPacketSize
  const tooBig = Buffer.from([0x30, 0x80, 0x02, 0x00]); // 256 bytes
  const resSize = decodeMqttPackets(tooBig, 128);
  assert.equal(resSize.error, "packet exceeds max size");
  assert.equal(resSize.remaining.length, 0);

  assert.throws(() => encodeString("a".repeat(65_536)), RangeError);
});

test("publishRetainedMessages resolves promptly if broker closes before CONNACK", async () => {
  const server = net.createServer((socket) => {
    socket.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as net.AddressInfo;
  try {
    const start = Date.now();
    const res = await publishRetainedMessages(
      [{ topic: "mine/config/thresholds", payload: "{}" }],
      { host: "127.0.0.1", port: addr.port, timeoutMs: 3000 }
    );
    assert.equal(res.published, false);
    assert.ok(Date.now() - start < 1000);
  } finally {
    server.close();
  }
});

test("publishRetainedMessages supports TLS with trusted CA and rejects untrusted certificates", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mine-mqtt-tls-"));
  const keyPath = path.join(dir, "server.key");
  const certPath = path.join(dir, "server.crt");
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost,IP:127.0.0.1",
    "-days",
    "1",
  ], { stdio: "ignore" });

  const keyPem = fs.readFileSync(keyPath);
  const certPem = fs.readFileSync(certPath);
  const received: string[] = [];

  const server = tls.createServer({ key: keyPem, cert: certPem }, (socket) => {
    let rx = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const { packets, remaining } = decodeMqttPackets(rx);
      rx = Buffer.from(remaining);
      for (const pkt of packets) {
        if (pkt.type === 1) {
          socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
        } else if (pkt.type === 3) {
          const pub = parsePublishBody(pkt.flags, pkt.body);
          if (pub) {
            received.push(pub.topic);
            if (pub.packetId !== undefined) {
              socket.write(buildPubackPacket(pub.packetId));
            }
          }
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as net.AddressInfo;

  try {
    const trusted = await publishRetainedMessages(
      [{ topic: "mine/config/thresholds", payload: "{\"ok\":true}" }],
      {
        host: "127.0.0.1",
        port: addr.port,
        tls: true,
        ca: certPem,
        servername: "localhost",
        timeoutMs: 2000,
      }
    );
    assert.equal(trusted.published, true);
    assert.deepEqual(received, ["mine/config/thresholds"]);

    const untrusted = await publishRetainedMessages(
      [{ topic: "mine/config/thresholds", payload: "{\"ok\":true}" }],
      {
        host: "127.0.0.1",
        port: addr.port,
        tls: true,
        servername: "localhost",
        timeoutMs: 2000,
      }
    );
    assert.equal(untrusted.published, false);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
