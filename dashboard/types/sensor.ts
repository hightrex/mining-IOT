export type SensorType = "temperature" | "humidity" | "water_level" | "vibration";
export type PowerMode = "usb" | "mains" | "battery" | "deep_sleep";
export type DeviceStatus = "online" | "stale" | "offline";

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

export interface ThresholdConfig {
  temperatureMax: number;
  humidityMax: number;
  waterLevelMax: number;
  vibrationAlarm: boolean;
}

export interface IngestReadingItem {
  sensor_type: SensorType;
  value: number;
  raw_value?: number;
  unit: string;
  alarm?: boolean;
}

// Legacy single-reading payload or new batched telemetry payload for POST /api/ingest.
export interface IngestPayload {
  device_id: string;
  sensor_type?: SensorType;
  value?: number;
  raw_value?: number;
  unit?: string;
  alarm?: boolean;
  rssi_dbm?: number;
  battery_v?: number;
  battery_pct?: number;
  power_mode?: PowerMode;
  uptime_s?: number;
  last_rtt_ms?: number;
  sample_age_ms?: number;
  readings?: IngestReadingItem[];
}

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
      type: "thresholds";
      thresholds: ThresholdConfig;
    };

export const SENSOR_TYPES: SensorType[] = [
  "temperature",
  "humidity",
  "water_level",
  "vibration",
];

export const SENSOR_META: Record<
  SensorType,
  { label: string; useCase: string; icon: string; calibrationNote: string }
> = {
  temperature: {
    label: "Ambient Temperature",
    useCase: "Environmental monitoring (equipment room / ambient conditions)",
    icon: "thermometer",
    calibrationNote: "DHT11 (±2 °C accuracy, 2s min poll, -40..80 °C plausibility check).",
  },
  humidity: {
    label: "Relative Humidity",
    useCase: "Environmental monitoring (moisture / condensation control)",
    icon: "droplets",
    calibrationNote: "DHT11 (±5% RH accuracy, 0..100% bounds-checked).",
  },
  water_level: {
    label: "Sump / Water Level",
    useCase: "Process monitoring (sump water level, flood & pump control)",
    icon: "gauge",
    calibrationNote:
      "ESP32 ADC1 GPIO34 with 5-sample median filter; mapped 0–2800 raw → 0–100%. Switch VCC via D25 to reduce corrosion.",
  },
  vibration: {
    label: "Equipment Vibration",
    useCase: "Equipment health monitoring (conveyor, pump, motor bearing wear)",
    icon: "activity",
    calibrationNote:
      "SW-420 digital trigger (GPIO27) with interrupt latch between polls; adjust onboard pot if idle reads HIGH.",
  },
};
