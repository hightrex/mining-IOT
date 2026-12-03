export type SensorType = string;
export type PowerMode = "usb" | "mains" | "battery" | "deep_sleep";
export type DeviceStatus = "online" | "stale" | "offline";
export type SensorValueKind = "numeric" | "boolean";
export type ThresholdOp = "gte" | "lte" | "eq";

export interface SensorThresholdRule {
  enabled: boolean;
  op: ThresholdOp;
  value: number;
  hysteresis?: number;
  debounceCount?: number;
}

export type ThresholdConfig = Record<string, SensorThresholdRule>;
export type DeviceThresholdOverrides = Record<string, ThresholdConfig>;

export interface SensorDefinition {
  type: SensorType;
  label: string;
  unit: string;
  kind: SensorValueKind;
  useCase: string;
  calibrationNote: string;
  defaultThreshold?: SensorThresholdRule;
  step?: number;
  warningMargin?: number;
}

export interface SensorReading {
  id: number;
  deviceId: string;
  sensorType: SensorType;
  value: number;
  rawValue?: number | null;
  unit: string;
  alarm: boolean;
  sampleAgeMs?: number | null;
  timestamp: string; // ISO 8601
}

export interface DeviceTelemetry {
  deviceId: string;
  label: string | null;
  rssiDbm: number | null;
  batteryV: number | null;
  batteryPct: number | null;
  powerMode: PowerMode;
  uptimeS: number | null;
  lastRttMs: number | null;
  ingestMs: number | null;
  sampleAgeMs: number | null;
  lastSeen: string; // ISO 8601
  linkState?: "online" | "offline" | null;
  status: DeviceStatus;
}

export type AuditEventType =
  | "alarm_triggered"
  | "alarm_cleared"
  | "alarm_acknowledged"
  | "device_online"
  | "device_offline"
  | "threshold_updated";

export interface AuditEvent {
  id: number;
  deviceId: string;
  sensorType: SensorType | null;
  eventType: AuditEventType;
  severity: "info" | "warn" | "alarm";
  message: string;
  timestamp: string;
}

export interface IngestReadingItem {
  sensor_type: SensorType;
  value: number;
  raw_value?: number;
  unit: string;
  alarm?: boolean;
  recorded_at?: string;
}

// Legacy single-reading payload or batched telemetry payload for POST /api/ingest.
export interface IngestPayload {
  device_id: string;
  label?: string;
  sensor_type?: SensorType;
  value?: number;
  raw_value?: number;
  unit?: string;
  alarm?: boolean;
  recorded_at?: string;
  rssi_dbm?: number;
  battery_v?: number;
  battery_pct?: number;
  power_mode?: PowerMode;
  uptime_s?: number;
  last_rtt_ms?: number;
  sample_age_ms?: number;
  readings?: IngestReadingItem[];
}

export type AlarmAckMap = Record<string, string>;

export type StreamPacket =
  | {
      type: "telemetry";
      device: DeviceTelemetry;
      readings: SensorReading[];
      events: AuditEvent[];
    }
  | {
      type: "event";
      event: AuditEvent;
    }
  | {
      type: "ack";
      acks: AlarmAckMap;
    }
  | {
      type: "thresholds";
      thresholds: ThresholdConfig;
      deviceOverrides?: DeviceThresholdOverrides;
    };

export const SENSOR_TYPE_REGEX = /^[a-z0-9][a-z0-9_]{1,31}$/;

export function isValidSensorType(value: string): boolean {
  return SENSOR_TYPE_REGEX.test(value);
}

export const DEVICE_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;

export const RESERVED_DEVICE_IDS = new Set([
  "global",
  "all",
  "system",
  "time",
  "__proto__",
  "constructor",
  "prototype",
  "tostring",
  "valueof",
]);

export function isValidDeviceId(value: string): boolean {
  return (
    DEVICE_ID_REGEX.test(value) &&
    !RESERVED_DEVICE_IDS.has(value.toLowerCase())
  );
}

export const UNIT_REGEX = /^[a-zA-Z0-9%/°µμ._^ -]{1,16}$/;

export function isValidUnit(value: string): boolean {
  return UNIT_REGEX.test(value) && !/^[=+\-@\t\r]/.test(value);
}

/**
 * Core 4 sensors shown on an empty/initial dashboard before new sensor types arrive.
 */
export const CORE_SENSOR_TYPES: SensorType[] = [
  "temperature",
  "humidity",
  "water_level",
  "vibration",
];

/**
 * Known sensor definitions (core + common expansion sensors from the hardware kit).
 * Unlisted sensor_type slugs sent by firmware are also accepted and rendered via
 * getSensorMeta() fallback formatting.
 */
export const SENSOR_REGISTRY: Record<string, SensorDefinition> = {
  temperature: {
    type: "temperature",
    label: "Ambient Temperature",
    unit: "C",
    kind: "numeric",
    useCase: "Environmental monitoring (equipment room / ambient conditions)",
    calibrationNote: "DHT11 / BMP280 (±2 °C DHT11, -40..80 °C plausibility check).",
    defaultThreshold: { enabled: true, op: "gte", value: 45 },
    step: 0.5,
  },
  humidity: {
    type: "humidity",
    label: "Relative Humidity",
    unit: "%",
    kind: "numeric",
    useCase: "Environmental monitoring (moisture / condensation control)",
    calibrationNote: "DHT11 (±5% RH accuracy, 0..100% bounds-checked).",
    defaultThreshold: { enabled: true, op: "gte", value: 85 },
    step: 1,
  },
  water_level: {
    type: "water_level",
    label: "Sump / Water Level",
    unit: "%",
    kind: "numeric",
    useCase: "Process monitoring (sump water level, flood & pump control)",
    calibrationNote:
      "ESP32 ADC1 GPIO34 with 5-sample median filter; mapped 0–2800 raw → 0–100%.",
    defaultThreshold: { enabled: true, op: "gte", value: 40 },
    step: 1,
  },
  vibration: {
    type: "vibration",
    label: "Equipment Vibration",
    unit: "bool",
    kind: "boolean",
    useCase: "Equipment health monitoring (conveyor, pump, motor bearing wear)",
    calibrationNote:
      "SW-420 digital trigger (GPIO27) with interrupt latch between polls.",
    defaultThreshold: { enabled: true, op: "eq", value: 1 },
    step: 1,
  },
  pressure: {
    type: "pressure",
    label: "Barometric Pressure",
    unit: "hPa",
    kind: "numeric",
    useCase: "Ventilation / shaft airflow pressure differential monitoring (GY-BMP280)",
    calibrationNote: "I2C BMP280 (300–1100 hPa range; typical sea-level ~1013 hPa).",
    defaultThreshold: { enabled: false, op: "lte", value: 980 },
    step: 1,
    warningMargin: 10,
  },
  ultrasonic_level: {
    type: "ultrasonic_level",
    label: "Non-Contact Sump Distance",
    unit: "cm",
    kind: "numeric",
    useCase: "Non-contact sump / ore-bin level sensing (HC-SR04)",
    calibrationNote: "HC-SR04 pulse echo with 5-sample median filter (2–400 cm).",
    defaultThreshold: { enabled: false, op: "lte", value: 25 },
    step: 1,
  },
  voltage: {
    type: "voltage",
    label: "Supply Bus Voltage",
    unit: "V",
    kind: "numeric",
    useCase: "DC rail / battery bank health monitoring (divider sensor)",
    calibrationNote: "Voltage divider scaled to ESP32 ADC1 (low-voltage alarm on sag).",
    defaultThreshold: { enabled: false, op: "lte", value: 11.5 },
    step: 0.1,
  },
  soil_moisture: {
    type: "soil_moisture",
    label: "Tailings / Ground Moisture",
    unit: "%",
    kind: "numeric",
    useCase: "Slope stability / seepage moisture monitoring",
    calibrationNote: "Analog moisture probe on ADC1; map dry/wet calibration bounds.",
    defaultThreshold: { enabled: false, op: "gte", value: 75 },
    step: 1,
  },
  sound_level: {
    type: "sound_level",
    label: "Acoustic / Noise Level",
    unit: "%",
    kind: "numeric",
    useCase: "Crusher / fan abnormal acoustic anomaly detection (KY-037)",
    calibrationNote: "KY-037 analog envelope sampled over short window.",
    defaultThreshold: { enabled: false, op: "gte", value: 80 },
    step: 1,
  },
  tilt: {
    type: "tilt",
    label: "Enclosure Tilt / Tamper",
    unit: "bool",
    kind: "boolean",
    useCase: "Pole / equipment tilt or enclosure tamper detection",
    calibrationNote: "Digital tilt switch with edge/state check.",
    defaultThreshold: { enabled: false, op: "eq", value: 1 },
    step: 1,
  },
  rpm: {
    type: "rpm",
    label: "Conveyor / Fan Speed",
    unit: "RPM",
    kind: "numeric",
    useCase: "Pulley / ventilation fan speed monitoring (Hall or optical speed sensor)",
    calibrationNote: "Pulse counter over sample interval converted to RPM.",
    defaultThreshold: { enabled: false, op: "lte", value: 100 },
    step: 10,
  },
  light_level: {
    type: "light_level",
    label: "Ambient Light",
    unit: "%",
    kind: "numeric",
    useCase: "Enclosure door-open or tunnel lighting verification (LM393 / LDR)",
    calibrationNote: "ADC1 normalized 0–100% brightness.",
    defaultThreshold: { enabled: false, op: "gte", value: 90 },
    step: 1,
  },
  gas_ppm: {
    type: "gas_ppm",
    label: "Gas Concentration",
    unit: "ppm",
    kind: "numeric",
    useCase: "Underground gas / air quality proxy monitoring",
    calibrationNote: "Calibrate baseline in clean air before setting alarm ppm.",
    defaultThreshold: { enabled: false, op: "gte", value: 200 },
    step: 5,
  },
  rain_detect: {
    type: "rain_detect",
    label: "Moisture / Leak Detect",
    unit: "bool",
    kind: "boolean",
    useCase: "Cabinet roof leak or surface water ingress trigger",
    calibrationNote: "Digital DO trigger from raindrop board.",
    defaultThreshold: { enabled: false, op: "eq", value: 1 },
    step: 1,
  },
  magnetic_detect: {
    type: "magnetic_detect",
    label: "Magnetic Proximity",
    unit: "bool",
    kind: "boolean",
    useCase: "Gate / guard interlock or Hall proximity trigger (KY-003 / KY-024)",
    calibrationNote: "Digital Hall sensor state.",
    defaultThreshold: { enabled: false, op: "eq", value: 1 },
    step: 1,
  },
};

function formatSlugLabel(slug: string): string {
  return slug
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function getSensorMeta(
  sensorType: string,
  fallbackUnit?: string
): SensorDefinition {
  const known = SENSOR_REGISTRY[sensorType];
  if (known) return known;

  const isBool = fallbackUnit === "bool";
  return {
    type: sensorType,
    label: formatSlugLabel(sensorType),
    unit: fallbackUnit ?? (isBool ? "bool" : ""),
    kind: isBool ? "boolean" : "numeric",
    useCase: "Custom expansion sensor telemetry",
    calibrationNote: "Auto-discovered from incoming node payload.",
    step: isBool ? 1 : 0.5,
  };
}

export function getDefaultThresholds(): ThresholdConfig {
  const defaults: ThresholdConfig = {};
  for (const [key, def] of Object.entries(SENSOR_REGISTRY)) {
    if (def.defaultThreshold) {
      defaults[key] = { ...def.defaultThreshold };
    }
  }
  return defaults;
}

export function normalizeThresholdRuleMap(raw: unknown): ThresholdConfig {
  const result: ThresholdConfig = {};
  if (!raw || typeof raw !== "object") return result;

  const obj = raw as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    if (!isValidSensorType(key)) continue;
    if (!val || typeof val !== "object") continue;
    const candidate = val as Record<string, unknown>;
    const enabled =
      typeof candidate.enabled === "boolean" ? candidate.enabled : true;
    const op: ThresholdOp =
      candidate.op === "lte" || candidate.op === "eq" || candidate.op === "gte"
        ? candidate.op
        : SENSOR_REGISTRY[key]?.kind === "boolean"
        ? "eq"
        : "gte";
    const numVal = Number(candidate.value);
    if (!Number.isFinite(numVal)) continue;

    const rule: SensorThresholdRule = { enabled, op, value: numVal };
    if (op !== "eq" && candidate.hysteresis !== undefined) {
      const hyst = Number(candidate.hysteresis);
      if (Number.isFinite(hyst) && hyst >= 0) {
        rule.hysteresis = hyst;
      }
    }
    if (candidate.debounceCount !== undefined) {
      const deb = Math.floor(Number(candidate.debounceCount));
      if (Number.isFinite(deb) && deb >= 1) {
        rule.debounceCount = Math.min(deb, 20);
      }
    }
    result[key] = rule;
  }

  return result;
}

/**
 * Normalizes only the threshold rules explicitly present in `raw` (supporting
 * both legacy 4-key objects and dynamic ThresholdConfig maps) without seeding
 * defaults for omitted sensor types.
 */
export function normalizePartialThresholds(raw: unknown): ThresholdConfig {
  const result: ThresholdConfig = {};
  if (!raw || typeof raw !== "object") return result;

  const obj = raw as Record<string, unknown>;

  // Backwards compatibility with legacy 4-key format.
  if (typeof obj.temperatureMax === "number" && Number.isFinite(obj.temperatureMax)) {
    result.temperature = { enabled: true, op: "gte", value: obj.temperatureMax };
  }
  if (typeof obj.humidityMax === "number" && Number.isFinite(obj.humidityMax)) {
    result.humidity = { enabled: true, op: "gte", value: obj.humidityMax };
  }
  if (typeof obj.waterLevelMax === "number" && Number.isFinite(obj.waterLevelMax)) {
    result.water_level = { enabled: true, op: "gte", value: obj.waterLevelMax };
  }
  if (typeof obj.vibrationAlarm === "boolean") {
    result.vibration = { enabled: obj.vibrationAlarm, op: "eq", value: 1 };
  }

  return { ...result, ...normalizeThresholdRuleMap(obj) };
}

/**
 * Normalizes both legacy flat threshold objects ({ temperatureMax, ... })
 * and the dynamic ThresholdConfig map into a clean ThresholdConfig.
 */
export function normalizeThresholds(raw: unknown): ThresholdConfig {
  return { ...getDefaultThresholds(), ...normalizePartialThresholds(raw) };
}

export type HistoryWindow = "live" | "15m" | "1h" | "6h" | "24h" | "7d";

/**
 * Returns the pre-alarm warning threshold. Uses `warningMargin` when specified
 * (e.g., barometric pressure), an absolute hysteresis/default margin when
 * `rule.value <= 0`, and otherwise 85% (`gte`) or +5% (`lte`) of trigger.
 */
export function getWarningThreshold(
  rule?: SensorThresholdRule,
  warningMargin?: number
): number | null {
  if (!rule || !rule.enabled || rule.op === "eq") return null;
  if (warningMargin !== undefined && warningMargin > 0) {
    return Number(
      (rule.op === "lte"
        ? rule.value + warningMargin
        : rule.value - warningMargin
      ).toFixed(1)
    );
  }
  if (rule.value <= 0) {
    const margin = (rule.hysteresis ?? 0) > 0 ? rule.hysteresis! : 2;
    return Number(
      (rule.op === "lte" ? rule.value + margin : rule.value - margin).toFixed(1)
    );
  }
  if (rule.op === "gte") return Number((rule.value * 0.85).toFixed(1));
  if (rule.op === "lte") return Number((rule.value * 1.05).toFixed(1));
  return null;
}

export function isPreAlarmWarning(
  value: number,
  rule?: SensorThresholdRule,
  isAlarm?: boolean,
  warningMargin?: number
): boolean {
  if (isAlarm) return false;
  const warnLevel = getWarningThreshold(rule, warningMargin);
  if (warnLevel === null || !rule) return false;
  return rule.op === "lte" ? value <= warnLevel : value >= warnLevel;
}
