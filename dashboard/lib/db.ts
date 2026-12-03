import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import type {
  AuditEvent,
  AuditEventType,
  DeviceStatus,
  DeviceTelemetry,
  PowerMode,
  SensorReading,
  SensorType,
  ThresholdConfig,
} from "@/types/sensor";

const DB_PATH = process.env.DATABASE_PATH ?? "./data/readings.db";

const dir = path.dirname(DB_PATH);
if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS readings (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id     TEXT    NOT NULL,
    sensor_type   TEXT    NOT NULL,
    value         REAL    NOT NULL,
    raw_value     REAL,
    unit          TEXT    NOT NULL,
    alarm         INTEGER NOT NULL,
    sample_age_ms REAL,
    timestamp     TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_readings_sensor_time
    ON readings (sensor_type, id DESC);
  CREATE INDEX IF NOT EXISTS idx_readings_device_sensor
    ON readings (device_id, sensor_type, id DESC);

  CREATE TABLE IF NOT EXISTS devices (
    device_id     TEXT PRIMARY KEY,
    label         TEXT,
    rssi_dbm      INTEGER,
    battery_v     REAL,
    battery_pct   REAL,
    power_mode    TEXT NOT NULL DEFAULT 'mains',
    uptime_s      INTEGER,
    last_rtt_ms   REAL,
    ingest_ms     REAL,
    sample_age_ms REAL,
    last_seen     TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id   TEXT NOT NULL,
    sensor_type TEXT,
    event_type  TEXT NOT NULL,
    severity    TEXT NOT NULL,
    message     TEXT NOT NULL,
    timestamp   TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_id_desc
    ON events (id DESC);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Safe column migration for pre-existing readings.db files.
const existingCols = new Set(
  (db.prepare("PRAGMA table_info(readings)").all() as Array<{ name: string }>).map(
    (c) => c.name
  )
);
if (!existingCols.has("raw_value")) {
  db.exec("ALTER TABLE readings ADD COLUMN raw_value REAL");
}
if (!existingCols.has("sample_age_ms")) {
  db.exec("ALTER TABLE readings ADD COLUMN sample_age_ms REAL");
}

const DEFAULT_THRESHOLDS: ThresholdConfig = {
  temperatureMax: Number(process.env.TEMP_ALARM_C ?? 45),
  humidityMax: Number(process.env.HUMIDITY_ALARM_PCT ?? 85),
  waterLevelMax: Number(process.env.WATER_ALARM_PCT ?? 40),
  vibrationAlarm: true,
};

export function getThresholds(): ThresholdConfig {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'thresholds'")
    .get() as { value: string } | undefined;
  if (!row) return DEFAULT_THRESHOLDS;
  try {
    return { ...DEFAULT_THRESHOLDS, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_THRESHOLDS;
  }
}

export function updateThresholds(next: ThresholdConfig): ThresholdConfig {
  const merged: ThresholdConfig = {
    temperatureMax: Number(next.temperatureMax),
    humidityMax: Number(next.humidityMax),
    waterLevelMax: Number(next.waterLevelMax),
    vibrationAlarm: Boolean(next.vibrationAlarm),
  };
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('thresholds', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(JSON.stringify(merged));

  insertEvent({
    deviceId: "system",
    sensorType: null,
    eventType: "threshold_updated",
    severity: "info",
    message: `Thresholds updated: Temp ≥ ${merged.temperatureMax}°C, Humidity ≥ ${merged.humidityMax}%, Water ≥ ${merged.waterLevelMax}%, Vib alarm ${merged.vibrationAlarm ? "ON" : "OFF"}`,
  });

  return merged;
}

export function evaluateAlarm(
  sensorType: SensorType,
  value: number,
  thresholds: ThresholdConfig
): boolean {
  switch (sensorType) {
    case "temperature":
      return value >= thresholds.temperatureMax;
    case "humidity":
      return value >= thresholds.humidityMax;
    case "water_level":
      return value >= thresholds.waterLevelMax;
    case "vibration":
      return thresholds.vibrationAlarm && value >= 1;
  }
}

export interface BatchIngestItem {
  sensorType: SensorType;
  value: number;
  rawValue?: number | null;
  unit: string;
  alarm?: boolean;
}

export interface BatchIngestInput {
  deviceId: string;
  label?: string;
  rssiDbm?: number | null;
  batteryV?: number | null;
  batteryPct?: number | null;
  powerMode?: PowerMode;
  uptimeS?: number | null;
  lastRttMs?: number | null;
  sampleAgeMs?: number | null;
  items: BatchIngestItem[];
}

const insertReadingStmt = db.prepare(`
  INSERT INTO readings (device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp)
  VALUES (@deviceId, @sensorType, @value, @rawValue, @unit, @alarm, @sampleAgeMs, @timestamp)
`);

const prevReadingStmt = db.prepare(`
  SELECT alarm FROM readings
  WHERE device_id = ? AND sensor_type = ?
  ORDER BY id DESC
  LIMIT 1
`);

const upsertDeviceStmt = db.prepare(`
  INSERT INTO devices (
    device_id, label, rssi_dbm, battery_v, battery_pct, power_mode,
    uptime_s, last_rtt_ms, ingest_ms, sample_age_ms, last_seen
  )
  VALUES (
    @deviceId, @label, @rssiDbm, @batteryV, @batteryPct, @powerMode,
    @uptimeS, @lastRttMs, @ingestMs, @sampleAgeMs, @lastSeen
  )
  ON CONFLICT(device_id) DO UPDATE SET
    label         = COALESCE(excluded.label, devices.label),
    rssi_dbm      = COALESCE(excluded.rssi_dbm, devices.rssi_dbm),
    battery_v     = COALESCE(excluded.battery_v, devices.battery_v),
    battery_pct   = COALESCE(excluded.battery_pct, devices.battery_pct),
    power_mode    = COALESCE(excluded.power_mode, devices.power_mode),
    uptime_s      = COALESCE(excluded.uptime_s, devices.uptime_s),
    last_rtt_ms   = COALESCE(excluded.last_rtt_ms, devices.last_rtt_ms),
    ingest_ms     = excluded.ingest_ms,
    sample_age_ms = COALESCE(excluded.sample_age_ms, devices.sample_age_ms),
    last_seen     = excluded.last_seen
`);

const insertEventStmt = db.prepare(`
  INSERT INTO events (device_id, sensor_type, event_type, severity, message, timestamp)
  VALUES (@deviceId, @sensorType, @eventType, @severity, @message, @timestamp)
`);

export function insertEvent(input: {
  deviceId: string;
  sensorType: SensorType | null;
  eventType: AuditEventType;
  severity: "info" | "warn" | "alarm";
  message: string;
  timestamp?: string;
}): AuditEvent {
  const timestamp = input.timestamp ?? new Date().toISOString();
  const res = insertEventStmt.run({
    deviceId: input.deviceId,
    sensorType: input.sensorType,
    eventType: input.eventType,
    severity: input.severity,
    message: input.message,
    timestamp,
  });
  return {
    id: Number(res.lastInsertRowid),
    deviceId: input.deviceId,
    sensorType: input.sensorType,
    eventType: input.eventType,
    severity: input.severity,
    message: input.message,
    timestamp,
  };
}

export function ingestBatch(input: BatchIngestInput): {
  readings: SensorReading[];
  device: DeviceTelemetry;
  events: AuditEvent[];
  ingestMs: number;
} {
  const startNs = process.hrtime.bigint();
  const timestamp = new Date().toISOString();
  const thresholds = getThresholds();

  const runTx = db.transaction(() => {
    const existingDevice = db
      .prepare("SELECT device_id, last_seen, power_mode FROM devices WHERE device_id = ?")
      .get(input.deviceId) as
      | { device_id: string; last_seen: string; power_mode: PowerMode }
      | undefined;

    const createdEvents: AuditEvent[] = [];
    if (!existingDevice) {
      createdEvents.push(
        insertEvent({
          deviceId: input.deviceId,
          sensorType: null,
          eventType: "device_online",
          severity: "info",
          message: `Node ${input.deviceId} joined fleet.`,
          timestamp,
        })
      );
    } else {
      const elapsedMs = Date.now() - Date.parse(existingDevice.last_seen);
      const offlineCutoffMs =
        existingDevice.power_mode === "deep_sleep" ? 300_000 : 60_000;
      if (elapsedMs > offlineCutoffMs) {
        createdEvents.push(
          insertEvent({
            deviceId: input.deviceId,
            sensorType: null,
            eventType: "device_online",
            severity: "info",
            message: `Node ${input.deviceId} reconnected after ${Math.round(elapsedMs / 1000)}s.`,
            timestamp,
          })
        );
      }
    }

    const createdReadings: SensorReading[] = [];

    for (const item of input.items) {
      const prevRow = prevReadingStmt.get(input.deviceId, item.sensorType) as
        | { alarm: number }
        | undefined;
      const prevAlarm = prevRow ? Boolean(prevRow.alarm) : false;

      const computedAlarm = evaluateAlarm(item.sensorType, item.value, thresholds);
      const finalAlarm = item.alarm === true || computedAlarm;

      const result = insertReadingStmt.run({
        deviceId: input.deviceId,
        sensorType: item.sensorType,
        value: item.value,
        rawValue: item.rawValue ?? null,
        unit: item.unit,
        alarm: finalAlarm ? 1 : 0,
        sampleAgeMs: input.sampleAgeMs ?? null,
        timestamp,
      });

      const reading: SensorReading = {
        id: Number(result.lastInsertRowid),
        deviceId: input.deviceId,
        sensorType: item.sensorType,
        value: item.value,
        rawValue: item.rawValue ?? null,
        unit: item.unit,
        alarm: finalAlarm,
        sampleAgeMs: input.sampleAgeMs ?? null,
        timestamp,
      };
      createdReadings.push(reading);

      if (finalAlarm && !prevAlarm) {
        createdEvents.push(
          insertEvent({
            deviceId: input.deviceId,
            sensorType: item.sensorType,
            eventType: "alarm_triggered",
            severity: "alarm",
            message: `${item.sensorType} alarm triggered (${formatValue(item.sensorType, item.value, item.unit)})`,
            timestamp,
          })
        );
      } else if (!finalAlarm && prevAlarm) {
        createdEvents.push(
          insertEvent({
            deviceId: input.deviceId,
            sensorType: item.sensorType,
            eventType: "alarm_cleared",
            severity: "info",
            message: `${item.sensorType} returned to normal (${formatValue(item.sensorType, item.value, item.unit)})`,
            timestamp,
          })
        );
      }
    }

    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const ingestMs = Number(elapsedMs.toFixed(2));

    upsertDeviceStmt.run({
      deviceId: input.deviceId,
      label: input.label ?? null,
      rssiDbm: input.rssiDbm ?? null,
      batteryV: input.batteryV ?? null,
      batteryPct: input.batteryPct ?? null,
      powerMode: input.powerMode ?? "mains",
      uptimeS: input.uptimeS ?? null,
      lastRttMs: input.lastRttMs ?? null,
      ingestMs,
      sampleAgeMs: input.sampleAgeMs ?? null,
      lastSeen: timestamp,
    });

    const deviceRow = db
      .prepare("SELECT * FROM devices WHERE device_id = ?")
      .get(input.deviceId);

    return {
      readings: createdReadings,
      device: rowToDevice(deviceRow),
      events: createdEvents,
      ingestMs,
    };
  });

  return runTx();
}

function formatValue(type: SensorType, value: number, unit: string): string {
  if (type === "vibration") return value >= 1 ? "DETECTED" : "Stable";
  return `${value.toFixed(1)} ${unit}`;
}

export function getLatestReadings(deviceId?: string): SensorReading[] {
  if (deviceId) {
    const rows = db
      .prepare(
        `SELECT r.* FROM readings r
         INNER JOIN (
           SELECT sensor_type, MAX(id) AS max_id
           FROM readings
           WHERE device_id = ?
           GROUP BY sensor_type
         ) latest
         ON r.sensor_type = latest.sensor_type AND r.id = latest.max_id`
      )
      .all(deviceId) as any[];
    return rows.map(rowToReading);
  }

  const rows = db
    .prepare(
      `SELECT r.* FROM readings r
       INNER JOIN (
         SELECT sensor_type, MAX(id) AS max_id
         FROM readings
         GROUP BY sensor_type
       ) latest
       ON r.sensor_type = latest.sensor_type AND r.id = latest.max_id`
    )
    .all() as any[];
  return rows.map(rowToReading);
}

export function getHistory(
  sensorType: SensorType,
  limit = 60,
  deviceId?: string
): SensorReading[] {
  const safeLimit = Math.min(Math.max(1, limit), 500);
  const rows = deviceId
    ? (db
        .prepare(
          `SELECT * FROM readings
           WHERE sensor_type = ? AND device_id = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sensorType, deviceId, safeLimit) as any[])
    : (db
        .prepare(
          `SELECT * FROM readings
           WHERE sensor_type = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sensorType, safeLimit) as any[]);

  return rows.map(rowToReading).reverse();
}

export function getRecentReadings(limit = 50, deviceId?: string): SensorReading[] {
  const safeLimit = Math.min(Math.max(1, limit), 500);
  const rows = deviceId
    ? (db
        .prepare(
          `SELECT * FROM readings WHERE device_id = ? ORDER BY id DESC LIMIT ?`
        )
        .all(deviceId, safeLimit) as any[])
    : (db
        .prepare(`SELECT * FROM readings ORDER BY id DESC LIMIT ?`)
        .all(safeLimit) as any[]);
  return rows.map(rowToReading);
}

export function getDevices(): DeviceTelemetry[] {
  const rows = db
    .prepare("SELECT * FROM devices ORDER BY last_seen DESC")
    .all() as any[];
  return rows.map(rowToDevice);
}

export function getEvents(limit = 50, deviceId?: string): AuditEvent[] {
  const safeLimit = Math.min(Math.max(1, limit), 200);
  const rows = deviceId
    ? (db
        .prepare(
          `SELECT * FROM events WHERE device_id = ? OR device_id = 'system' ORDER BY id DESC LIMIT ?`
        )
        .all(deviceId, safeLimit) as any[])
    : (db
        .prepare(`SELECT * FROM events ORDER BY id DESC LIMIT ?`)
        .all(safeLimit) as any[]);
  return rows.map(rowToEvent);
}

function computeStatus(lastSeenIso: string, powerMode: PowerMode): DeviceStatus {
  const ageMs = Date.now() - Date.parse(lastSeenIso);
  if (powerMode === "deep_sleep") {
    if (ageMs <= 120_000) return "online";
    if (ageMs <= 300_000) return "stale";
    return "offline";
  }
  if (ageMs <= 15_000) return "online";
  if (ageMs <= 60_000) return "stale";
  return "offline";
}

function rowToReading(row: any): SensorReading {
  return {
    id: row.id,
    deviceId: row.device_id,
    sensorType: row.sensor_type,
    value: row.value,
    rawValue: row.raw_value ?? null,
    unit: row.unit,
    alarm: Boolean(row.alarm),
    sampleAgeMs: row.sample_age_ms ?? null,
    timestamp: row.timestamp,
  };
}

function rowToDevice(row: any): DeviceTelemetry {
  const powerMode = (row.power_mode ?? "mains") as PowerMode;
  return {
    deviceId: row.device_id,
    label: row.label ?? null,
    rssiDbm: row.rssi_dbm ?? null,
    batteryV: row.battery_v ?? null,
    batteryPct: row.battery_pct ?? null,
    powerMode,
    uptimeS: row.uptime_s ?? null,
    lastRttMs: row.last_rtt_ms ?? null,
    ingestMs: row.ingest_ms ?? null,
    sampleAgeMs: row.sample_age_ms ?? null,
    lastSeen: row.last_seen,
    status: computeStatus(row.last_seen, powerMode),
  };
}

function rowToEvent(row: any): AuditEvent {
  return {
    id: row.id,
    deviceId: row.device_id,
    sensorType: row.sensor_type ?? null,
    eventType: row.event_type,
    severity: row.severity,
    message: row.message,
    timestamp: row.timestamp,
  };
}

export default db;
