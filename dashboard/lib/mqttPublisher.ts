import net from "net";
import {
  buildConnectPacket,
  buildDisconnectPacket,
  buildPublishPacket,
  decodeMqttPackets,
} from "@/lib/mqttCodec";
import type {
  DeviceThresholdOverrides,
  ThresholdConfig,
} from "@/types/sensor";

export interface MqttConfigMessage {
  topic: string;
  payload: string;
}

function serializeRulesPayload(
  scope: string,
  thresholds: ThresholdConfig
): string {
  const rules: Record<
    string,
    {
      enabled: boolean;
      op: string;
      value: number;
      hysteresis: number;
      debounce: number;
    }
  > = {};

  for (const [sensorType, rule] of Object.entries(thresholds)) {
    rules[sensorType] = {
      enabled: rule.enabled,
      op: rule.op,
      value: rule.value,
      hysteresis: rule.hysteresis ?? 0,
      debounce: rule.debounceCount ?? 1,
    };
  }

  return JSON.stringify({
    scope,
    updated_at: new Date().toISOString(),
    rules,
  });
}

export function buildThresholdConfigMessages(
  globalThresholds: ThresholdConfig,
  deviceOverrides: DeviceThresholdOverrides,
  clearedDeviceId?: string
): MqttConfigMessage[] {
  const messages: MqttConfigMessage[] = [
    {
      topic: "mine/config/thresholds",
      payload: serializeRulesPayload("global", globalThresholds),
    },
  ];

  for (const [deviceId, overrideRules] of Object.entries(deviceOverrides)) {
    const merged: ThresholdConfig = { ...globalThresholds, ...overrideRules };
    messages.push({
      topic: `mine/${deviceId}/config`,
      payload: serializeRulesPayload(deviceId, merged),
    });
  }

  if (clearedDeviceId && !deviceOverrides[clearedDeviceId]) {
    // Empty retained payload clears the per-device override on the broker.
    messages.push({
      topic: `mine/${clearedDeviceId}/config`,
      payload: "",
    });
  }

  return messages;
}

export async function publishRetainedMessages(
  messages: MqttConfigMessage[],
  opts?: {
    host?: string;
    port?: number;
    username?: string;
    password?: string;
    timeoutMs?: number;
  }
): Promise<{ published: boolean; reason?: string }> {
  if (messages.length === 0) return { published: true };
  if (process.env.DISABLE_MQTT_CONFIG_PUBLISH === "1") {
    return { published: false, reason: "disabled" };
  }

  const host = opts?.host ?? process.env.MQTT_HOST ?? "127.0.0.1";
  const port = opts?.port ?? Number(process.env.MQTT_PORT ?? 1883);
  const username = opts?.username ?? process.env.MQTT_USERNAME;
  const password = opts?.password ?? process.env.MQTT_PASSWORD;
  const timeoutMs = opts?.timeoutMs ?? 1200;

  return new Promise((resolve) => {
    let settled = false;
    let rxBuffer = Buffer.alloc(0);
    const pendingAcks = new Set<number>();

    const finish = (published: boolean, reason?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!published && !socket.destroyed) {
        socket.destroy();
      }
      resolve(reason ? { published, reason } : { published });
    };

    const socket = net.createConnection({ host, port }, () => {
      socket.write(
        buildConnectPacket(
          `mine-config-pub-${process.pid}-${Date.now()}`,
          username,
          password,
          10
        )
      );
    });

    const timer = setTimeout(() => {
      finish(false, "timeout");
    }, timeoutMs);

    socket.on("data", (chunk) => {
      rxBuffer = Buffer.concat([rxBuffer, chunk]);
      const { packets, remaining, error } = decodeMqttPackets(rxBuffer);
      if (error) {
        finish(false, error);
        return;
      }
      rxBuffer = Buffer.from(remaining);

      for (const pkt of packets) {
        if (pkt.type === 2) {
          const returnCode = pkt.body[1] ?? 0;
          if (returnCode !== 0) {
            finish(false, `connack_${returnCode}`);
            return;
          }
          for (let i = 0; i < messages.length; i++) {
            const msg = messages[i]!;
            const packetId = i + 1;
            pendingAcks.add(packetId);
            socket.write(
              buildPublishPacket(msg.topic, msg.payload, {
                retain: true,
                qos: 1,
                packetId,
              })
            );
          }
        } else if (pkt.type === 4 && pkt.body.length >= 2) {
          const ackId = pkt.body.readUInt16BE(0);
          pendingAcks.delete(ackId);
          if (pendingAcks.size === 0) {
            socket.write(buildDisconnectPacket(), () => {
              socket.end();
              finish(true);
            });
            return;
          }
        }
      }
    });

    socket.on("error", (err) => {
      finish(false, err.message);
    });

    socket.on("close", () => {
      finish(false, "closed_before_ack");
    });
  });
}

export async function publishThresholdConfigs(
  globalThresholds: ThresholdConfig,
  deviceOverrides: DeviceThresholdOverrides,
  clearedDeviceId?: string
): Promise<{ published: boolean; reason?: string }> {
  const messages = buildThresholdConfigMessages(
    globalThresholds,
    deviceOverrides,
    clearedDeviceId
  );
  return publishRetainedMessages(messages);
}
