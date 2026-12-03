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
import fs from "fs";
import net from "net";
import tls from "tls";
import { loadEnvLocal } from "../lib/envFile";
import {
  buildConnectPacket,
  buildPubackPacket,
  buildSubscribePacket,
  decodeMqttPackets,
  extractStatusDeviceId,
  extractTelemetryDeviceId,
  parsePublishBody,
} from "../lib/mqttCodec";
import { isValidDeviceId } from "../types/sensor";

export {
  buildConnectPacket,
  buildPubackPacket,
  buildSubscribePacket,
  decodeMqttPackets,
  extractStatusDeviceId,
  extractTelemetryDeviceId,
  parsePublishBody,
};

export function validateAndBindTelemetryPayload(
  topic: string,
  rawPayload: string
): { ok: true; deviceId: string; payload: string } | { ok: false; reason: string } {
  const topicDeviceId = extractTelemetryDeviceId(topic);
  if (!topicDeviceId || !isValidDeviceId(topicDeviceId)) {
    return { ok: false, reason: "invalid telemetry topic device_id" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return { ok: false, reason: "invalid json" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "payload must be a JSON object" };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.device_id !== undefined) {
    if (typeof obj.device_id !== "string" || obj.device_id !== topicDeviceId) {
      return { ok: false, reason: "device_id mismatch" };
    }
  } else {
    obj.device_id = topicDeviceId;
  }

  return {
    ok: true,
    deviceId: topicDeviceId,
    payload: JSON.stringify(obj),
  };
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
      signal: AbortSignal.timeout(10_000),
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
  tls?: boolean;
  caCertPath?: string;
  clientCertPath?: string;
  clientKeyPath?: string;
  rejectUnauthorized?: boolean;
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
  const username =
    overrides.username ??
    process.env.MQTT_BRIDGE_USERNAME ??
    env.MQTT_BRIDGE_USERNAME ??
    process.env.MQTT_USERNAME ??
    env.MQTT_USERNAME;
  const password =
    overrides.password ??
    process.env.MQTT_BRIDGE_PASSWORD ??
    env.MQTT_BRIDGE_PASSWORD ??
    process.env.MQTT_PASSWORD ??
    env.MQTT_PASSWORD;
  const keepaliveSec = overrides.keepaliveSec ?? 30;
  const useTls = overrides.tls ?? (process.env.MQTT_TLS ?? env.MQTT_TLS) === "1";
  const caCertPath = overrides.caCertPath ?? process.env.MQTT_CA_CERT ?? env.MQTT_CA_CERT;
  const clientCertPath =
    overrides.clientCertPath ?? process.env.MQTT_CLIENT_CERT ?? env.MQTT_CLIENT_CERT;
  const clientKeyPath =
    overrides.clientKeyPath ?? process.env.MQTT_CLIENT_KEY ?? env.MQTT_CLIENT_KEY;
  const rejectUnauthorized =
    overrides.rejectUnauthorized ??
    (process.env.MQTT_REJECT_UNAUTHORIZED ?? env.MQTT_REJECT_UNAUTHORIZED) !== "0";

  if (!apiKey) {
    console.error("INGEST_API_KEY not found in .env.local or .env.bridge.");
    process.exit(1);
  }
  const resolvedApiKey: string = apiKey;

  let stopped = false;
  let backoffMs = 1000;
  let activeSocket: net.Socket | tls.TLSSocket | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;

  const MAX_QUEUE_PER_DEVICE = 64;
  const deviceQueues = new Map<string, { tail: Promise<void>; depth: number }>();

  function enqueueForDevice(deviceId: string, task: () => Promise<void>): void {
    const entry = deviceQueues.get(deviceId) ?? {
      tail: Promise.resolve(),
      depth: 0,
    };
    if (entry.depth >= MAX_QUEUE_PER_DEVICE) {
      console.warn(
        `[MQTT] Per-device queue full (${MAX_QUEUE_PER_DEVICE}) for "${deviceId}" — dropping packet`
      );
      return;
    }
    entry.depth++;
    entry.tail = entry.tail
      .then(task)
      .catch((err) => {
        console.error(`[MQTT] Queue task error for "${deviceId}":`, err);
      })
      .finally(() => {
        entry.depth--;
        if (entry.depth === 0) {
          deviceQueues.delete(deviceId);
        }
      });
    deviceQueues.set(deviceId, entry);
  }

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

    const onConnected = () => {
      console.log(
        `Connected to MQTT broker ${host}:${port} (${useTls ? "TLS" : "TCP"}), sending CONNECT...`
      );
      client.write(
        buildConnectPacket(
          `mine-dashboard-${process.pid}`,
          username,
          password,
          keepaliveSec
        )
      );
    };

    const client: net.Socket | tls.TLSSocket = useTls
      ? tls.connect(
          {
            host,
            port,
            ca: caCertPath ? fs.readFileSync(caCertPath) : undefined,
            cert: clientCertPath ? fs.readFileSync(clientCertPath) : undefined,
            key: clientKeyPath ? fs.readFileSync(clientKeyPath) : undefined,
            rejectUnauthorized,
            servername: host,
          },
          onConnected
        )
      : net.createConnection({ host, port }, onConnected);
    activeSocket = client;

    let rxBuffer = Buffer.alloc(0);
    let awaitingPingResp = false;
    let pingTimer: NodeJS.Timeout | null = null;
    const pingIntervalMs = Math.max(2000, Math.floor((keepaliveSec * 1000) * 0.65));

    function startPingTimer() {
      if (pingTimer) clearInterval(pingTimer);
      awaitingPingResp = false;
      pingTimer = setInterval(() => {
        if (client.destroyed) return;
        if (awaitingPingResp) {
          console.warn("MQTT keepalive timeout (no PINGRESP) — resetting socket.");
          client.destroy();
          return;
        }
        awaitingPingResp = true;
        client.write(Buffer.from([0xc0, 0x00])); // PINGREQ
      }, pingIntervalMs);
    }

    client.on("data", (chunk) => {
      rxBuffer = Buffer.concat([rxBuffer, chunk]);
      const { packets, remaining, error } = decodeMqttPackets(rxBuffer);
      if (error) {
        console.error(`MQTT protocol decode error (${error}) — resetting socket.`);
        client.destroy();
        return;
      }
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
          startPingTimer();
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
            if (!isValidDeviceId(statusDeviceId)) {
              console.warn(`[MQTT LWT ${msg.topic}] rejected invalid device_id "${statusDeviceId}"`);
              continue;
            }
            const state = msg.payload.trim().toLowerCase();
            if (state === "offline" || state === "online") {
              console.log(`[MQTT LWT ${msg.topic}] ${statusDeviceId} -> ${state}`);
              const statusBody = JSON.stringify({
                device_id: statusDeviceId,
                status: state,
                reason: state === "offline" ? "MQTT LWT disconnect" : "MQTT online",
              });
              enqueueForDevice(statusDeviceId, () =>
                postJson(statusUrl, resolvedApiKey, statusBody)
              );
            }
            continue;
          }

          const bound = validateAndBindTelemetryPayload(msg.topic, msg.payload);
          if (!bound.ok) {
            console.warn(`[MQTT ${msg.topic}] dropped telemetry (${bound.reason})`);
            continue;
          }

          console.log(`[MQTT ${msg.topic}] forwarding batch`);
          enqueueForDevice(bound.deviceId, () =>
            postJson(ingestUrl, resolvedApiKey, bound.payload)
          );
        }
      }
    });

    client.on("error", (err) => {
      console.error(`MQTT socket error (${host}:${port}):`, err.message);
    });

    client.on("close", () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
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
