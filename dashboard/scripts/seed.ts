/**
 * seed.ts
 * -------
 * Simulates an ESP32 fleet by POSTing batched telemetry to the running dashboard.
 * Useful for demos when hardware isn't plugged in, or to test multi-node fleet view.
 *
 * Usage:
 *   npm run seed
 *   npm run seed -- --fleet   # simulates two nodes (sim-conveyor-01 + sim-sump-02)
 */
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

const env = loadEnvLocal();
const API_KEY = env.INGEST_API_KEY;
const BASE_URL = "http://localhost:3000/api/ingest";
const FLEET_MODE = process.argv.includes("--fleet");

if (!API_KEY) {
  console.error("INGEST_API_KEY not found in .env.local — copy .env.example first.");
  process.exit(1);
}

function randomWalk(current: number, min: number, max: number, step: number): number {
  const next = current + (Math.random() * 2 - 1) * step;
  return Math.min(max, Math.max(min, next));
}

async function publishNodeBatch(payload: Record<string, unknown>) {
  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": API_KEY as string },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    console.error(`Failed to publish batch for ${payload.device_id}: ${res.status}`);
  } else {
    console.log(`Published batch for ${payload.device_id}`);
  }
}

async function main() {
  let temp = 28;
  let humidity = 45;
  let level = 15;
  let batteryPct = 88;
  let uptime = 0;

  console.log(
    `Simulating ${FLEET_MODE ? "2-node fleet" : "1 node"} — Ctrl+C to stop.`
  );

  setInterval(async () => {
    uptime += 3;
    temp = randomWalk(temp, 15, 52, 1.5);
    humidity = randomWalk(humidity, 25, 90, 2.5);
    level = randomWalk(level, 0, 80, 4);
    const vib = Math.random() < 0.08;

    await publishNodeBatch({
      device_id: "sim-conveyor-01",
      label: "Conveyor Drive",
      rssi_dbm: -56 + Math.round(Math.random() * 4 - 2),
      power_mode: "mains",
      uptime_s: uptime,
      last_rtt_ms: 18 + Math.round(Math.random() * 12),
      sample_age_ms: 14,
      readings: [
        { sensor_type: "temperature", value: Number(temp.toFixed(1)), unit: "C" },
        { sensor_type: "humidity", value: Number(humidity.toFixed(1)), unit: "%" },
        { sensor_type: "water_level", value: Number(level.toFixed(1)), unit: "%" },
        { sensor_type: "vibration", value: vib ? 1 : 0, unit: "bool" },
      ],
    });

    if (FLEET_MODE) {
      batteryPct = Math.max(15, batteryPct - 0.1);
      await publishNodeBatch({
        device_id: "sim-sump-02",
        label: "Pit Sump Battery",
        rssi_dbm: -71 + Math.round(Math.random() * 6 - 3),
        power_mode: "battery",
        battery_v: Number((3.2 + (batteryPct / 100) * 1.0).toFixed(2)),
        battery_pct: Number(batteryPct.toFixed(1)),
        uptime_s: uptime,
        last_rtt_ms: 34 + Math.round(Math.random() * 20),
        sample_age_ms: 21,
        readings: [
          { sensor_type: "temperature", value: Number((temp - 3.2).toFixed(1)), unit: "C" },
          { sensor_type: "humidity", value: Number(Math.min(99, humidity + 12).toFixed(1)), unit: "%" },
          { sensor_type: "water_level", value: Number(Math.min(95, level + 22).toFixed(1)), unit: "%" },
          { sensor_type: "vibration", value: 0, unit: "bool" },
        ],
      });
    }
  }, 3000);
}

void main();
