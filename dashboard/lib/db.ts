import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import {
  getDefaultThresholds,
  getSensorMeta,
  isValidDeviceId,
  normalizePartialThresholds,
  normalizeThresholdRuleMap,
  type AlarmAckMap,
  type AuditEvent,
  type AuditEventType,
  type DeviceStatus,
  type DeviceTelemetry,
  type DeviceThresholdOverrides,
  type PowerMode,
  type SensorReading,
  type SensorThresholdRule,
  type SensorType,
  type ThresholdConfig,
} from "@/types/sensor";

const DB_PATH = process.env.DATABASE_PATH ?? "./data/readings.db";

const dir = path.dirname(DB_PATH);
if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

export class CapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapacityError";
  }
}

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
  CREATE INDEX IF NOT EXISTS idx_readings_timestamp
    ON readings (timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_readings_sensor_ts
    ON readings (sensor_type, timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_readings_device_sensor_ts
    ON readings (device_id, sensor_type, timestamp DESC);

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
    last_seen     TEXT NOT NULL,
    link_state    TEXT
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
  CREATE INDEX IF NOT EXISTS idx_events_timestamp
    ON events (timestamp DESC);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    username   TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
    ON sessions (expires_at);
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
const existingDeviceCols = new Set(
  (db.prepare("PRAGMA table_info(devices)").all() as Array<{ name: string }>).map(
    (c) => c.name
  )
);
if (!existingDeviceCols.has("link_state")) {
  db.exec("ALTER TABLE devices ADD COLUMN link_state TEXT");
}

function getEnvBaseThresholds(): ThresholdConfig {
  const base = getDefaultThresholds();
  if (process.env.TEMP_ALARM_C !== undefined) {
    const val = Number(process.env.TEMP_ALARM_C);
    if (Number.isFinite(val) && base.temperature) {
      base.temperature = { ...base.temperature, value: val };
    }
  }
  if (process.env.HUMIDITY_ALARM_PCT !== undefined) {
    const val = Number(process.env.HUMIDITY_ALARM_PCT);
    if (Number.isFinite(val) && base.humidity) {
      base.humidity = { ...base.humidity, value: val };
    }
  }
  if (process.env.WATER_ALARM_PCT !== undefined) {
    const val = Number(process.env.WATER_ALARM_PCT);
    if (Number.isFinite(val) && base.water_level) {
      base.water_level = { ...base.water_level, value: val };
    }
  }
  return base;
}

function getStoredGlobalThresholdOverrides(): ThresholdConfig {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'thresholds'")
    .get() as { value: string } | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value);
    return normalizePartialThresholds(parsed);
  } catch {
    return {};
  }
}

export function getGlobalThresholds(): ThresholdConfig {
  const envBase = getEnvBaseThresholds();
  return { ...envBase, ...getStoredGlobalThresholdOverrides() };
}

export function getDeviceThresholdOverrides(): DeviceThresholdOverrides {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'device_thresholds'")
    .get() as { value: string } | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    const clean: DeviceThresholdOverrides = Object.create(null) as DeviceThresholdOverrides;
    for (const [deviceId, rawRules] of Object.entries(parsed)) {
      if (!isValidDeviceId(deviceId)) continue;
      const normalized = normalizeThresholdRuleMap(rawRules);
      if (Object.keys(normalized).length > 0) {
        clean[deviceId] = normalized;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function getThresholds(deviceId?: string): ThresholdConfig {
  const global = getGlobalThresholds();
  if (!deviceId) return global;
  const overrides = getDeviceThresholdOverrides();
  const devRules = Object.prototype.hasOwnProperty.call(overrides, deviceId)
    ? overrides[deviceId]
    : undefined;
  return devRules ? { ...global, ...devRules } : global;
}

function summarizeActiveRules(rules: ThresholdConfig): string {
  return Object.entries(rules)
    .filter(([, r]) => r.enabled)
    .slice(0, 6)
    .map(([key, r]) => {
      const opSymbol = r.op === "lte" ? "≤" : r.op === "eq" ? "=" : "≥";
      const extras: string[] = [];
      if ((r.hysteresis ?? 0) > 0) extras.push(`hyst ${r.hysteresis}`);
      if ((r.debounceCount ?? 1) > 1) extras.push(`${r.debounceCount}x`);
      const suffix = extras.length > 0 ? ` [${extras.join(", ")}]` : "";
      return `${key} ${opSymbol} ${r.value}${suffix}`;
    })
    .join(", ");
}

export function updateThresholds(
  next: unknown,
  deviceId?: string
): ThresholdConfig {
  const tx = db.transaction(() => {
    if (deviceId && deviceId !== "global") {
      const overrides = getDeviceThresholdOverrides();
      const incoming = normalizeThresholdRuleMap(next);
      const mergedDevice: ThresholdConfig = {
        ...(overrides[deviceId] ?? {}),
        ...incoming,
      };
      overrides[deviceId] = mergedDevice;

      db.prepare(
        `INSERT INTO settings (key, value) VALUES ('device_thresholds', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).run(JSON.stringify(overrides));

      const effective = getThresholds(deviceId);
      const activeSummary = summarizeActiveRules(effective);
      insertEvent({
        deviceId,
        sensorType: null,
        eventType: "threshold_updated",
        severity: "info",
        message: activeSummary
          ? `Node ${deviceId} thresholds overridden (${activeSummary})`
          : `Node ${deviceId} thresholds overridden (all alarms disabled)`,
      });

      return effective;
    }

    const incoming = normalizePartialThresholds(next);
    const nextStored: ThresholdConfig = {
      ...getStoredGlobalThresholdOverrides(),
      ...incoming,
    };

    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('thresholds', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(JSON.stringify(nextStored));

    const effective: ThresholdConfig = {
      ...getEnvBaseThresholds(),
      ...nextStored,
    };

    const activeSummary = summarizeActiveRules(effective);
    insertEvent({
      deviceId: "system",
      sensorType: null,
      eventType: "threshold_updated",
      severity: "info",
      message: activeSummary
        ? `Thresholds updated (${activeSummary})`
        : "Thresholds updated (all alarms disabled)",
    });

    return effective;
  });

  return tx();
}

export function clearDeviceThresholds(deviceId: string): ThresholdConfig {
  const tx = db.transaction(() => {
    const overrides = getDeviceThresholdOverrides();
    if (Object.prototype.hasOwnProperty.call(overrides, deviceId)) {
      delete overrides[deviceId];
      db.prepare(
        `INSERT INTO settings (key, value) VALUES ('device_thresholds', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).run(JSON.stringify(overrides));

      insertEvent({
        deviceId,
        sensorType: null,
        eventType: "threshold_updated",
        severity: "info",
        message: `Node ${deviceId} reverted to global default thresholds.`,
      });
    }
    return getGlobalThresholds();
  });

  return tx();
}

function isRuleBreaching(rule: SensorThresholdRule, value: number): boolean {
  switch (rule.op) {
    case "gte":
      return value >= rule.value;
    case "lte":
      return value <= rule.value;
    case "eq":
      return value === rule.value;
  }
}

function isRuleClearing(rule: SensorThresholdRule, value: number): boolean {
  const hyst = Math.max(0, rule.hysteresis ?? 0);
  switch (rule.op) {
    case "gte":
      return value < rule.value - hyst;
    case "lte":
      return value > rule.value + hyst;
    case "eq":
      return value !== rule.value;
  }
}

export function evaluateAlarm(
  sensorType: SensorType,
  value: number,
  thresholds: ThresholdConfig,
  options?: { prevAlarm?: boolean; recentValues?: number[] }
): boolean {
  const rule = thresholds[sensorType];
  if (!rule || !rule.enabled) return false;

  if (options?.prevAlarm) {
    return !isRuleClearing(rule, value);
  }

  if (!isRuleBreaching(rule, value)) return false;

  const debounceCount = Math.max(1, Math.floor(rule.debounceCount ?? 1));
  if (debounceCount <= 1) return true;

  const prior = options?.recentValues ?? [];
  if (prior.length < debounceCount - 1) return false;
  return prior
    .slice(0, debounceCount - 1)
    .every((v) => isRuleBreaching(rule, v));
}

export interface BatchIngestItem {
  sensorType: SensorType;
  value: number;
  rawValue?: number | null;
  unit: string;
  alarm?: boolean;
  recordedAt?: string;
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
  recordedAt?: string;
  items: BatchIngestItem[];
}

const insertReadingStmt = db.prepare(`
  INSERT INTO readings (device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp)
  VALUES (@deviceId, @sensorType, @value, @rawValue, @unit, @alarm, @sampleAgeMs, @timestamp)
`);

const prevReadingStmt = db.prepare(`
  SELECT alarm FROM readings
  WHERE device_id = ? AND sensor_type = ? AND timestamp <= ?
  ORDER BY timestamp DESC, id DESC
  LIMIT 1
`);

const recentValuesStmt = db.prepare(`
  SELECT value FROM readings
  WHERE device_id = ? AND sensor_type = ? AND timestamp <= ?
  ORDER BY timestamp DESC, id DESC
  LIMIT ?
`);

const upsertDeviceStmt = db.prepare(`
  INSERT INTO devices (
    device_id, label, rssi_dbm, battery_v, battery_pct, power_mode,
    uptime_s, last_rtt_ms, ingest_ms, sample_age_ms, last_seen, link_state
  )
  VALUES (
    @deviceId, @label, @rssiDbm, @batteryV, @batteryPct, @powerMode,
    @uptimeS, @lastRttMs, @ingestMs, @sampleAgeMs, @lastSeen, 'online'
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
    last_seen     = excluded.last_seen,
    link_state    = 'online'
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

/**
 * Accepts an optional edge timestamp (from NTP-synced firmware) if it parses to
 * a plausible modern date not ahead of server time by > 60s; otherwise uses
 * server ingest time.
 */
function resolveReadingTimestamp(
  candidate: string | undefined,
  serverIso: string,
  serverNowMs: number
): string {
  if (!candidate) return serverIso;
  const parsedMs = Date.parse(candidate);
  const minValidMs = Date.UTC(2024, 0, 1);
  if (!Number.isFinite(parsedMs)) return serverIso;
  if (parsedMs < minValidMs || parsedMs > serverNowMs + 60_000) {
    return serverIso;
  }
  return new Date(parsedMs).toISOString();
}

export function ingestBatch(input: BatchIngestInput): {
  readings: SensorReading[];
  device: DeviceTelemetry;
  events: AuditEvent[];
  ingestMs: number;
} {
  const startNs = process.hrtime.bigint();
  const serverNowMs = Date.now();
  const timestamp = new Date(serverNowMs).toISOString();
  const thresholds = getThresholds(input.deviceId);

  const maxDevices = Math.max(1, Number(process.env.MAX_DEVICES ?? 200) || 200);
  const maxSensorTypes = Math.max(1, Number(process.env.MAX_SENSOR_TYPES ?? 100) || 100);

  const runTx = db.transaction(() => {
    const existingDevice = db
      .prepare("SELECT device_id, last_seen, power_mode, link_state FROM devices WHERE device_id = ?")
      .get(input.deviceId) as
      | { device_id: string; last_seen: string; power_mode: PowerMode; link_state: string | null }
      | undefined;

    if (!existingDevice) {
      const devCount = (
        db.prepare("SELECT COUNT(*) AS cnt FROM devices").get() as { cnt: number }
      ).cnt;
      if (devCount >= maxDevices) {
        throw new CapacityError(`device limit reached (${maxDevices})`);
      }
    }

    const existingTypes = new Set(
      (
        db.prepare("SELECT DISTINCT sensor_type FROM readings").all() as Array<{
          sensor_type: string;
        }>
      ).map((r) => r.sensor_type)
    );
    let newTypeCount = 0;
    for (const item of input.items) {
      if (!existingTypes.has(item.sensorType)) {
        existingTypes.add(item.sensorType);
        newTypeCount++;
      }
    }
    if (newTypeCount > 0 && existingTypes.size > maxSensorTypes) {
      throw new CapacityError(`sensor_type limit reached (${maxSensorTypes})`);
    }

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
      const elapsedMs = serverNowMs - Date.parse(existingDevice.last_seen);
      const offlineCutoffMs =
        existingDevice.power_mode === "deep_sleep" ? 300_000 : 60_000;
      if (existingDevice.link_state === "offline" || elapsedMs > offlineCutoffMs) {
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
      const readingTs = resolveReadingTimestamp(
        item.recordedAt ?? input.recordedAt,
        timestamp,
        serverNowMs
      );
      const prevRow = prevReadingStmt.get(
        input.deviceId,
        item.sensorType,
        readingTs
      ) as { alarm: number } | undefined;
      const prevAlarm = prevRow ? Boolean(prevRow.alarm) : false;

      const rule = thresholds[item.sensorType];
      const debounceNeeded =
        !prevAlarm && rule?.enabled ? Math.max(1, Math.floor(rule.debounceCount ?? 1)) - 1 : 0;
      const recentValues =
        debounceNeeded > 0
          ? (
              recentValuesStmt.all(
                input.deviceId,
                item.sensorType,
                readingTs,
                debounceNeeded
              ) as Array<{ value: number }>
            ).map((r) => r.value)
          : undefined;

      const computedAlarm = evaluateAlarm(item.sensorType, item.value, thresholds, {
        prevAlarm,
        recentValues,
      });
      const finalAlarm = item.alarm === true || computedAlarm;

      const result = insertReadingStmt.run({
        deviceId: input.deviceId,
        sensorType: item.sensorType,
        value: item.value,
        rawValue: item.rawValue ?? null,
        unit: item.unit,
        alarm: finalAlarm ? 1 : 0,
        sampleAgeMs: input.sampleAgeMs ?? null,
        timestamp: readingTs,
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
        timestamp: readingTs,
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
            timestamp: readingTs,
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
            timestamp: readingTs,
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
  const meta = getSensorMeta(type, unit);
  if (meta.kind === "boolean") return value >= 1 ? "DETECTED" : "Stable";
  return `${value.toFixed(1)} ${unit}`.trim();
}

export function getSensorTypes(deviceId?: string): SensorType[] {
  const rows = deviceId
    ? (db
        .prepare("SELECT DISTINCT sensor_type FROM readings WHERE device_id = ? ORDER BY sensor_type")
        .all(deviceId) as Array<{ sensor_type: string }>)
    : (db
        .prepare("SELECT DISTINCT sensor_type FROM readings ORDER BY sensor_type")
        .all() as Array<{ sensor_type: string }>);
  return rows.map((r) => r.sensor_type);
}

export function getLatestReadings(deviceId?: string): SensorReading[] {
  if (deviceId) {
    const rows = db
      .prepare(
        `SELECT id, device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp
         FROM (
           SELECT *, ROW_NUMBER() OVER (PARTITION BY sensor_type ORDER BY timestamp DESC, id DESC) AS rn
           FROM readings
           WHERE device_id = ?
         )
         WHERE rn = 1
         ORDER BY sensor_type ASC`
      )
      .all(deviceId) as any[];
    return rows.map(rowToReading);
  }

  const rows = db
    .prepare(
      `SELECT id, device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp
       FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY device_id, sensor_type ORDER BY timestamp DESC, id DESC) AS rn
         FROM readings
       )
       WHERE rn = 1
       ORDER BY device_id ASC, sensor_type ASC`
    )
    .all() as any[];
  return rows.map(rowToReading);
}

function downsamplePerDevice(
  rows: SensorReading[],
  maxPointsPerDevice = 180
): SensorReading[] {
  const byDevice = new Map<string, SensorReading[]>();
  for (const r of rows) {
    const list = byDevice.get(r.deviceId) ?? [];
    list.push(r);
    byDevice.set(r.deviceId, list);
  }

  const kept: SensorReading[] = [];
  for (const list of byDevice.values()) {
    if (list.length <= maxPointsPerDevice) {
      kept.push(...list);
      continue;
    }
    const stride = (list.length - 1) / (maxPointsPerDevice - 1);
    const pickedIndices = new Set<number>([0, list.length - 1]);
    for (let i = 1; i < maxPointsPerDevice - 1; i++) {
      pickedIndices.add(Math.round(i * stride));
    }
    // Preserve alarm episode boundaries (start/end) and min/max extrema rather
    // than retaining every single row during sustained alarm plateaus.
    let i = 0;
    while (i < list.length) {
      if (!list[i]?.alarm) {
        i++;
        continue;
      }
      const start = i;
      let minIdx = i;
      let maxIdx = i;
      while (i + 1 < list.length && list[i + 1]?.alarm) {
        i++;
        const v = list[i]!.value;
        if (v < list[minIdx]!.value) minIdx = i;
        if (v > list[maxIdx]!.value) maxIdx = i;
      }
      const end = i;
      pickedIndices.add(start);
      pickedIndices.add(end);
      pickedIndices.add(minIdx);
      pickedIndices.add(maxIdx);
      i++;
    }
    const sortedIndices = Array.from(pickedIndices).sort((a, b) => a - b);
    for (const idx of sortedIndices) {
      const item = list[idx];
      if (item) kept.push(item);
    }
  }

  return kept.sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id
  );
}

export function getHistory(
  sensorType: SensorType,
  limit = 60,
  deviceId?: string,
  sinceIso?: string
): SensorReading[] {
  if (sinceIso) {
    const countRow = deviceId
      ? (db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM readings
             WHERE sensor_type = ? AND device_id = ? AND timestamp >= ?`
          )
          .get(sensorType, deviceId, sinceIso) as { cnt: number })
      : (db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM readings
             WHERE sensor_type = ? AND timestamp >= ?`
          )
          .get(sensorType, sinceIso) as { cnt: number });

    if (countRow.cnt <= 5000) {
      const rows = deviceId
        ? (db
            .prepare(
              `SELECT * FROM readings
               WHERE sensor_type = ? AND device_id = ? AND timestamp >= ?
               ORDER BY timestamp ASC, id ASC`
            )
            .all(sensorType, deviceId, sinceIso) as any[])
        : (db
            .prepare(
              `SELECT * FROM readings
               WHERE sensor_type = ? AND timestamp >= ?
               ORDER BY timestamp ASC, id ASC`
            )
            .all(sensorType, sinceIso) as any[]);
      return downsamplePerDevice(rows.map(rowToReading), 180);
    }

    const sinceMs = Date.parse(sinceIso);
    const spanSec = Math.max(
      1,
      Math.ceil((Date.now() - (Number.isFinite(sinceMs) ? sinceMs : Date.now())) / 1000)
    );
    const bucketSec = Math.max(1, Math.floor(spanSec / 180));

    const bucketedRows = deviceId
      ? (db
          .prepare(
            `SELECT id, device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp
             FROM (
               SELECT *,
                 ROW_NUMBER() OVER (
                   PARTITION BY device_id, (CAST(strftime('%s', timestamp) AS INTEGER) / CAST(? AS INTEGER))
                   ORDER BY alarm DESC, value DESC, id DESC
                 ) AS rn_peak,
                 ROW_NUMBER() OVER (
                   PARTITION BY device_id, (CAST(strftime('%s', timestamp) AS INTEGER) / CAST(? AS INTEGER))
                   ORDER BY timestamp DESC, id DESC
                 ) AS rn_last
               FROM readings
               WHERE sensor_type = ? AND device_id = ? AND timestamp >= ?
             )
             WHERE rn_peak = 1 OR rn_last = 1
             ORDER BY timestamp ASC, id ASC`
          )
          .all(bucketSec, bucketSec, sensorType, deviceId, sinceIso) as any[])
      : (db
          .prepare(
            `SELECT id, device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp
             FROM (
               SELECT *,
                 ROW_NUMBER() OVER (
                   PARTITION BY device_id, (CAST(strftime('%s', timestamp) AS INTEGER) / CAST(? AS INTEGER))
                   ORDER BY alarm DESC, value DESC, id DESC
                 ) AS rn_peak,
                 ROW_NUMBER() OVER (
                   PARTITION BY device_id, (CAST(strftime('%s', timestamp) AS INTEGER) / CAST(? AS INTEGER))
                   ORDER BY timestamp DESC, id DESC
                 ) AS rn_last
               FROM readings
               WHERE sensor_type = ? AND timestamp >= ?
             )
             WHERE rn_peak = 1 OR rn_last = 1
             ORDER BY timestamp ASC, id ASC`
          )
          .all(bucketSec, bucketSec, sensorType, sinceIso) as any[]);

    return bucketedRows.map(rowToReading);
  }

  const safeLimit = Math.min(Math.max(1, limit), 500);
  if (deviceId) {
    const rows = db
      .prepare(
        `SELECT * FROM readings
         WHERE sensor_type = ? AND device_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(sensorType, deviceId, safeLimit) as any[];
    return rows.map(rowToReading).reverse();
  }

  const rows = db
    .prepare(
      `SELECT id, device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp
       FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY device_id ORDER BY id DESC) AS rn
         FROM readings
         WHERE sensor_type = ?
       )
       WHERE rn <= ?
       ORDER BY id ASC`
    )
    .all(sensorType, safeLimit) as any[];

  return rows.map(rowToReading);
}

export function getAllHistories(
  limit = 60,
  deviceId?: string,
  sinceIso?: string
): Record<string, SensorReading[]> {
  const sensorTypes = getSensorTypes(deviceId);
  const histories: Record<string, SensorReading[]> = {};
  for (const sensorType of sensorTypes) {
    histories[sensorType] = getHistory(sensorType, limit, deviceId, sinceIso);
  }
  return histories;
}

export function getRecentReadings(
  limit = 50,
  deviceId?: string,
  sinceIso?: string
): SensorReading[] {
  const safeLimit = Math.min(Math.max(1, limit), 5000);
  if (sinceIso) {
    const rows = deviceId
      ? (db
          .prepare(
            `SELECT * FROM readings
             WHERE device_id = ? AND timestamp >= ?
             ORDER BY timestamp DESC, id DESC
             LIMIT ?`
          )
          .all(deviceId, sinceIso, safeLimit) as any[])
      : (db
          .prepare(
            `SELECT * FROM readings
             WHERE timestamp >= ?
             ORDER BY timestamp DESC, id DESC
             LIMIT ?`
          )
          .all(sinceIso, safeLimit) as any[]);
    return rows.map(rowToReading);
  }

  const bounded = Math.min(safeLimit, 500);
  const rows = deviceId
    ? (db
        .prepare(
          `SELECT * FROM readings WHERE device_id = ? ORDER BY id DESC LIMIT ?`
        )
        .all(deviceId, bounded) as any[])
    : (db
        .prepare(`SELECT * FROM readings ORDER BY id DESC LIMIT ?`)
        .all(bounded) as any[]);
  return rows.map(rowToReading);
}

export function pruneOldTelemetry(
  readingRetentionDays = Number(process.env.RETENTION_DAYS ?? 30),
  eventRetentionDays = Number(process.env.EVENT_RETENTION_DAYS ?? 90),
  nowMs = Date.now()
): { deletedReadings: number; deletedEvents: number } {
  let deletedReadings = 0;
  let deletedEvents = 0;

  const tx = db.transaction(() => {
    if (Number.isFinite(readingRetentionDays) && readingRetentionDays > 0) {
      const cutoffIso = new Date(
        nowMs - readingRetentionDays * 24 * 60 * 60 * 1000
      ).toISOString();
      const res = db
        .prepare("DELETE FROM readings WHERE timestamp < ?")
        .run(cutoffIso);
      deletedReadings = res.changes;
    }

    if (Number.isFinite(eventRetentionDays) && eventRetentionDays > 0) {
      const evCutoffIso = new Date(
        nowMs - eventRetentionDays * 24 * 60 * 60 * 1000
      ).toISOString();
      const res = db
        .prepare("DELETE FROM events WHERE timestamp < ?")
        .run(evCutoffIso);
      deletedEvents = res.changes;
    }
  });

  tx();
  db.pragma("optimize");
  if (deletedReadings > 0 || deletedEvents > 0) {
    db.pragma("wal_checkpoint(TRUNCATE)");
  }

  return { deletedReadings, deletedEvents };
}

export function getDevices(): DeviceTelemetry[] {
  const rows = db
    .prepare("SELECT * FROM devices ORDER BY last_seen DESC")
    .all() as any[];
  return rows.map(rowToDevice);
}

export function getAlarmAcks(): AlarmAckMap {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'alarm_acks'")
    .get() as { value: string } | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    const clean: AlarmAckMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") clean[k] = v;
    }
    return clean;
  } catch {
    return {};
  }
}

export function acknowledgeAlarms(deviceId = "all"): {
  event: AuditEvent;
  acks: AlarmAckMap;
} {
  const tx = db.transaction(() => {
    const nowIso = new Date().toISOString();
    const current = getAlarmAcks();
    const next: AlarmAckMap = { ...current, [deviceId]: nowIso };

    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('alarm_acks', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(JSON.stringify(next));

    const event = insertEvent({
      deviceId,
      sensorType: null,
      eventType: "alarm_acknowledged",
      severity: "info",
      message:
        deviceId === "all"
          ? "Operator acknowledged active site alarms."
          : `Operator acknowledged alarms for ${deviceId}.`,
      timestamp: nowIso,
    });

    return { event, acks: next };
  });

  return tx();
}

export function getLatestAlarmTriggerTimes(
  deviceId?: string
): Record<string, string> {
  const rows = deviceId
    ? (db
        .prepare(
          `SELECT device_id, sensor_type, MAX(timestamp) AS triggered_at
           FROM events
           WHERE event_type = 'alarm_triggered' AND device_id = ? AND sensor_type IS NOT NULL
           GROUP BY device_id, sensor_type`
        )
        .all(deviceId) as Array<{
          device_id: string;
          sensor_type: string;
          triggered_at: string;
        }>)
    : (db
        .prepare(
          `SELECT device_id, sensor_type, MAX(timestamp) AS triggered_at
           FROM events
           WHERE event_type = 'alarm_triggered' AND sensor_type IS NOT NULL
           GROUP BY device_id, sensor_type`
        )
        .all() as Array<{
          device_id: string;
          sensor_type: string;
          triggered_at: string;
        }>);

  const map: Record<string, string> = {};
  for (const row of rows) {
    map[`${row.device_id}:${row.sensor_type}`] = row.triggered_at;
  }
  return map;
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

export function markDeviceLinkState(
  deviceId: string,
  linkState: "online" | "offline",
  reason?: string
): { device: DeviceTelemetry | null; event: AuditEvent | null } {
  const tx = db.transaction(() => {
    const existing = db
      .prepare("SELECT * FROM devices WHERE device_id = ?")
      .get(deviceId) as any | undefined;
    if (!existing) {
      return { device: null, event: null };
    }

    const prevLinkState = existing.link_state as string | null;
    const nowIso = new Date().toISOString();

    if (linkState === "online") {
      db.prepare(
        "UPDATE devices SET link_state = 'online', last_seen = ? WHERE device_id = ?"
      ).run(nowIso, deviceId);
    } else {
      db.prepare("UPDATE devices SET link_state = 'offline' WHERE device_id = ?").run(
        deviceId
      );
    }

    let event: AuditEvent | null = null;
    if (linkState === "offline" && prevLinkState !== "offline") {
      event = insertEvent({
        deviceId,
        sensorType: null,
        eventType: "device_offline",
        severity: "warn",
        message: reason
          ? `Node ${deviceId} offline (${reason}).`
          : `Node ${deviceId} went offline.`,
        timestamp: nowIso,
      });
    } else if (linkState === "online" && prevLinkState === "offline") {
      event = insertEvent({
        deviceId,
        sensorType: null,
        eventType: "device_online",
        severity: "info",
        message: `Node ${deviceId} online.`,
        timestamp: nowIso,
      });
    }

    const updated = db
      .prepare("SELECT * FROM devices WHERE device_id = ?")
      .get(deviceId);
    return { device: updated ? rowToDevice(updated) : null, event };
  });

  return tx();
}

export function sweepOfflineDevices(
  nowMs = Date.now()
): Array<{ device: DeviceTelemetry; event: AuditEvent }> {
  const candidates = db
    .prepare(
      "SELECT device_id, last_seen, power_mode FROM devices WHERE link_state IS NULL OR link_state != 'offline'"
    )
    .all() as Array<{ device_id: string; last_seen: string; power_mode: PowerMode }>;

  const transitions: Array<{ device: DeviceTelemetry; event: AuditEvent }> = [];
  const runSweep = db.transaction(() => {
    for (const row of candidates) {
      const lastSeenMs = Date.parse(row.last_seen);
      if (!Number.isFinite(lastSeenMs)) continue;
      const ageMs = nowMs - lastSeenMs;
      const cutoffMs = row.power_mode === "deep_sleep" ? 300_000 : 60_000;
      if (ageMs <= cutoffMs) continue;

      const { device, event } = markDeviceLinkState(
        row.device_id,
        "offline",
        `no telemetry for ${Math.round(ageMs / 1000)}s`
      );
      if (device && event) {
        transitions.push({ device, event });
      }
    }
  });

  runSweep();
  return transitions;
}

function computeStatus(
  lastSeenIso: string,
  powerMode: PowerMode,
  linkState?: string | null
): DeviceStatus {
  if (linkState === "offline") return "offline";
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
  const linkState =
    row.link_state === "online" || row.link_state === "offline"
      ? (row.link_state as "online" | "offline")
      : null;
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
    linkState,
    status: computeStatus(row.last_seen, powerMode, linkState),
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

export function createSessionRecord(
  tokenHash: string,
  username: string,
  expiresAtMs: number
): void {
  const nowMs = Date.now();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowMs);
    db.prepare(
      `INSERT INTO sessions (token_hash, username, created_at, expires_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(token_hash) DO UPDATE SET
         username = excluded.username,
         expires_at = excluded.expires_at`
    ).run(tokenHash, username, nowMs, expiresAtMs);
  });
  tx();
}

export function hasActiveSession(
  tokenHash: string,
  nowMs = Date.now()
): boolean {
  const row = db
    .prepare("SELECT expires_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash) as { expires_at: number } | undefined;
  if (!row) return false;
  if (row.expires_at <= nowMs) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return false;
  }
  return true;
}

export function revokeSessionRecord(tokenHash: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export default db;
