/**
 * serial-bridge.ts
 * ----------------
 * Reads live sensor output from a USB-connected ESP32 (either JSON telemetry
 * lines or Phase 1 bench text lines) and forwards batched telemetry to
 * POST /api/ingest.
 *
 * Close Arduino IDE's Serial Monitor before running so /dev/ttyUSB* is free.
 *
 * Usage:
 *   npm run bridge
 *   SERIAL_PORT=/dev/ttyUSB0 npm run bridge
 */
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import {
  isValidDeviceId,
  isValidSensorType,
  isValidUnit,
  type IngestPayload,
  type IngestReadingItem,
} from "../types/sensor";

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

function detectSerialPort(): string | null {
  const candidates = [
    process.argv[2],
    process.env.SERIAL_PORT,
    "/dev/ttyUSB0",
    "/dev/ttyUSB1",
    "/dev/ttyACM0",
    "/dev/ttyACM1",
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function parseJsonSerialLine(
  line: string,
  defaultDeviceId: string,
  lastRttMs?: number
): IngestPayload | null {
  if (!line.startsWith("{")) return null;
  try {
    const raw = JSON.parse(line) as Record<string, unknown>;
    if (!Array.isArray(raw.readings) || raw.readings.length === 0) return null;

    const readings: IngestReadingItem[] = [];
    for (const entry of raw.readings) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      if (
        typeof item.sensor_type !== "string" ||
        !isValidSensorType(item.sensor_type) ||
        typeof item.value !== "number" ||
        !Number.isFinite(item.value) ||
        typeof item.unit !== "string" ||
        !isValidUnit(item.unit)
      ) {
        continue;
      }
      readings.push({
        sensor_type: item.sensor_type,
        value: item.value,
        raw_value: typeof item.raw_value === "number" ? item.raw_value : undefined,
        unit: item.unit,
        alarm: typeof item.alarm === "boolean" ? item.alarm : undefined,
        recorded_at: typeof item.recorded_at === "string" ? item.recorded_at : undefined,
      });
    }

    if (readings.length === 0) return null;

    const candidateDeviceId =
      typeof raw.device_id === "string" ? raw.device_id.trim() : "";

    return {
      device_id: isValidDeviceId(candidateDeviceId)
        ? candidateDeviceId
        : defaultDeviceId,
      label: typeof raw.label === "string" ? raw.label : undefined,
      power_mode: "usb",
      uptime_s: typeof raw.uptime_s === "number" ? raw.uptime_s : undefined,
      sample_age_ms:
        typeof raw.sample_age_ms === "number" ? raw.sample_age_ms : undefined,
      recorded_at: typeof raw.recorded_at === "string" ? raw.recorded_at : undefined,
      last_rtt_ms: lastRttMs,
      readings,
    };
  } catch {
    return null;
  }
}

export function parseSerialLine(
  rawLine: string,
  deviceId = "esp32-mine-01",
  lastRttMs?: number
): IngestPayload | null {
  const line = rawLine.trim();
  if (!line) return null;

  const jsonPayload = parseJsonSerialLine(line, deviceId, lastRttMs);
  if (jsonPayload) return jsonPayload;

  const waterWetRaw = Number(process.env.WATER_WET_RAW ?? 2800);
  const readings: IngestReadingItem[] = [];

  const dhtMatch = line.match(/T:(-?\d+(?:\.\d+)?)C\s+H:(\d+(?:\.\d+)?)%/);
  if (dhtMatch?.[1] && dhtMatch?.[2]) {
    const temperature = Number(dhtMatch[1]);
    const humidity = Number(dhtMatch[2]);
    if (Number.isFinite(temperature)) {
      readings.push({
        sensor_type: "temperature",
        value: temperature,
        unit: "C",
      });
    }
    if (Number.isFinite(humidity)) {
      readings.push({
        sensor_type: "humidity",
        value: humidity,
        unit: "%",
      });
    }
  }

  const vibMatch = line.match(/VIB:(YES|no)/i);
  if (vibMatch?.[1]) {
    const detected = vibMatch[1].toUpperCase() === "YES";
    readings.push({
      sensor_type: "vibration",
      value: detected ? 1 : 0,
      unit: "bool",
    });
  }

  const waterMatch = line.match(/Water\s+raw:\s*(\d+)/i);
  if (waterMatch?.[1]) {
    const waterRaw = Number(waterMatch[1]);
    if (Number.isFinite(waterRaw)) {
      const clamped = Math.max(0, Math.min(waterWetRaw, waterRaw));
      const pct = Number(((clamped / Math.max(1, waterWetRaw)) * 100).toFixed(1));
      readings.push({
        sensor_type: "water_level",
        value: pct,
        raw_value: waterRaw,
        unit: "%",
      });
    }
  }

  if (readings.length === 0) return null;

  return {
    device_id: deviceId,
    power_mode: "usb",
    last_rtt_ms: lastRttMs,
    readings,
  };
}

async function publishBatch(
  ingestUrl: string,
  apiKey: string,
  payload: IngestPayload
): Promise<number | null> {
  const start = performance.now();
  try {
    const res = await fetch(ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const rttMs = Number((performance.now() - start).toFixed(1));
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`Ingest error (${res.status}): ${text}`);
      return null;
    }
    return rttMs;
  } catch (err) {
    console.error(
      `Cannot reach ${ingestUrl} — is the dashboard running (npm run dev)?`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

async function main() {
  const env = loadEnvLocal();
  const apiKey = process.env.INGEST_API_KEY ?? env.INGEST_API_KEY;
  const ingestUrl = process.env.INGEST_URL ?? "http://localhost:3000/api/ingest";
  const deviceId = process.env.DEVICE_ID ?? "esp32-mine-01";
  const baud = process.env.SERIAL_BAUD ?? "115200";

  if (!apiKey) {
    console.error("INGEST_API_KEY not found in .env.local — copy .env.example first.");
    process.exit(1);
  }

  const port = detectSerialPort();
  if (!port) {
    console.error(
      "No ESP32 serial port found (/dev/ttyUSB* or /dev/ttyACM*).\n" +
        "Plug in the ESP32 or specify SERIAL_PORT=/dev/ttyUSB0."
    );
    process.exit(1);
  }

  try {
    execFileSync("stty", ["-F", port, baud, "raw", "-echo", "-hupcl"]);
  } catch (err) {
    console.error(
      `Failed to configure serial port ${port}. Ensure Arduino Serial Monitor is closed ` +
        `and your user is in the dialout group (sudo usermod -aG dialout $USER).`
    );
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }

  console.log(`Serial bridge listening on ${port} @ ${baud} baud -> ${ingestUrl}`);
  console.log(`Device ID: ${deviceId} — Ctrl+C to stop.`);

  const MAX_SERIAL_BUFFER = 65_536;
  const MAX_QUEUE_DEPTH = 32;
  const stream = fs.createReadStream(port, { encoding: "utf-8" });
  let buffer = "";
  let lastRttMs: number | undefined;
  let sendTail: Promise<void> = Promise.resolve();
  let queueDepth = 0;

  stream.on("data", (chunk: string | Buffer) => {
    buffer += chunk.toString();
    if (buffer.length > MAX_SERIAL_BUFFER) {
      console.warn(
        `Serial buffer exceeded ${MAX_SERIAL_BUFFER} bytes without newline — discarding`
      );
      buffer = "";
      return;
    }
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const batch = parseSerialLine(line, deviceId, lastRttMs);
      if (!batch || !batch.readings) {
        if (line.trim()) console.log(`[serial] ${line.trim()}`);
        continue;
      }

      if (queueDepth >= MAX_QUEUE_DEPTH) {
        console.warn(`Serial send queue full (${MAX_QUEUE_DEPTH}) — dropping batch`);
        continue;
      }

      queueDepth++;
      sendTail = sendTail
        .then(async () => {
          batch.last_rtt_ms = lastRttMs;
          const rtt = await publishBatch(ingestUrl, apiKey, batch);
          if (rtt !== null) lastRttMs = rtt;
          const summary = batch.readings!
            .map((p) => `${p.sensor_type}=${p.value}${p.unit}${p.alarm ? "!" : ""}`)
            .join(" ");
          console.log(
            `[${new Date().toLocaleTimeString()}] ${summary} (${rtt !== null ? `RTT ${rtt}ms` : "failed"})`
          );
        })
        .catch((err) => {
          console.error("Serial publish queue error:", err);
        })
        .finally(() => {
          queueDepth--;
        });
    }
  });

  stream.on("error", (err) => {
    console.error(`Serial stream error on ${port}:`, err.message);
    process.exit(1);
  });
}

if (require.main === module) {
  void main();
}
