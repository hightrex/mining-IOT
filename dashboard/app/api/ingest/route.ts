import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidApiKey } from "@/lib/auth";
import { dispatchExternalAlerts } from "@/lib/alerts";
import { CapacityError, ingestBatch } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";
import { ensureOfflineMonitorStarted } from "@/lib/offlineMonitor";
import { readJsonWithLimit } from "@/lib/request";
import {
  isValidDeviceId,
  isValidUnit,
  SENSOR_TYPE_REGEX,
} from "@/types/sensor";

const sensorTypeSchema = z
  .string()
  .regex(SENSOR_TYPE_REGEX, "sensor_type must be 2-32 lowercase alphanumeric/underscore chars");
const deviceIdSchema = z
  .string()
  .refine(isValidDeviceId, "invalid device_id");
const unitSchema = z
  .string()
  .refine(isValidUnit, "invalid unit");
const powerModeEnum = z.enum(["usb", "mains", "battery", "deep_sleep"]);

const readingItemSchema = z.object({
  sensor_type: sensorTypeSchema,
  value: z.number().finite(),
  raw_value: z.number().finite().optional(),
  unit: unitSchema,
  alarm: z.boolean().optional(),
  recorded_at: z.string().max(64).optional(),
});

// Accepts both legacy single-reading POSTs and low-latency batched payloads.
const ingestSchema = z.union([
  z.object({
    device_id: deviceIdSchema,
    label: z.string().max(64).optional(),
    rssi_dbm: z.number().int().min(-120).max(0).optional(),
    battery_v: z.number().finite().min(0).max(30).optional(),
    battery_pct: z.number().finite().min(0).max(100).optional(),
    power_mode: powerModeEnum.optional(),
    uptime_s: z.number().int().min(0).optional(),
    last_rtt_ms: z.number().finite().min(0).max(60000).optional(),
    sample_age_ms: z.number().finite().min(0).max(60000).optional(),
    recorded_at: z.string().max(64).optional(),
    readings: z
      .array(readingItemSchema)
      .min(1)
      .max(32)
      .refine(
        (arr) => new Set(arr.map((r) => r.sensor_type)).size === arr.length,
        "duplicate sensor_type entries in readings batch"
      ),
  }),
  z.object({
    device_id: deviceIdSchema,
    label: z.string().max(64).optional(),
    sensor_type: sensorTypeSchema,
    value: z.number().finite(),
    raw_value: z.number().finite().optional(),
    unit: unitSchema,
    alarm: z.boolean().optional(),
    recorded_at: z.string().max(64).optional(),
    rssi_dbm: z.number().int().min(-120).max(0).optional(),
    battery_v: z.number().finite().min(0).max(30).optional(),
    battery_pct: z.number().finite().min(0).max(100).optional(),
    power_mode: powerModeEnum.optional(),
    uptime_s: z.number().int().min(0).optional(),
    last_rtt_ms: z.number().finite().min(0).max(60000).optional(),
    sample_age_ms: z.number().finite().min(0).max(60000).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  ensureOfflineMonitorStarted();
  const apiKey = req.headers.get("x-api-key");
  if (!isValidApiKey(apiKey)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const bodyRes = await readJsonWithLimit(req, 65_536);
  if (!bodyRes.ok) {
    return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
  }
  const body = bodyRes.data;

  const parsed = ingestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const items =
    "readings" in data
      ? data.readings.map((r) => ({
          sensorType: r.sensor_type,
          value: r.value,
          rawValue: r.raw_value ?? null,
          unit: r.unit,
          alarm: r.alarm,
          recordedAt: r.recorded_at,
        }))
      : [
          {
            sensorType: data.sensor_type,
            value: data.value,
            rawValue: data.raw_value ?? null,
            unit: data.unit,
            alarm: data.alarm,
            recordedAt: data.recorded_at,
          },
        ];

  let result;
  try {
    result = ingestBatch({
      deviceId: data.device_id,
      label: data.label,
      rssiDbm: data.rssi_dbm ?? null,
      batteryV: data.battery_v ?? null,
      batteryPct: data.battery_pct ?? null,
      powerMode: data.power_mode,
      uptimeS: data.uptime_s ?? null,
      lastRttMs: data.last_rtt_ms ?? null,
      sampleAgeMs: data.sample_age_ms ?? null,
      recordedAt: data.recorded_at,
      items,
    });
  } catch (err) {
    if (err instanceof CapacityError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    throw err;
  }

  readingBus.publish({
    type: "telemetry",
    device: result.device,
    readings: result.readings,
    events: result.events,
  });

  if (result.events.length > 0) {
    void dispatchExternalAlerts(result.events);
  }

  return NextResponse.json(
    {
      ok: true,
      count: result.readings.length,
      ingest_ms: result.ingestMs,
    },
    { status: 201 }
  );
}
