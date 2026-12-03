"use client";

import {
  getSensorMeta,
  type DeviceTelemetry,
  type DeviceThresholdOverrides,
  type SensorReading,
  type ThresholdConfig,
} from "@/types/sensor";

interface AlertBannerProps {
  unacknowledgedAlarms: SensorReading[];
  acknowledgedAlarms: SensorReading[];
  offlineDevices: DeviceTelemetry[];
  lowBatteryDevices: DeviceTelemetry[];
  thresholds: ThresholdConfig;
  deviceOverrides?: DeviceThresholdOverrides;
  nowMs: number;
  onAcknowledge: () => Promise<void>;
  acknowledging: boolean;
}

function formatAlarmList(
  alarms: SensorReading[],
  thresholds: ThresholdConfig,
  deviceOverrides?: DeviceThresholdOverrides
): string {
  return alarms
    .map((r) => {
      const meta = getSensorMeta(r.sensorType, r.unit);
      const val =
        meta.kind === "boolean"
          ? "Detected"
          : `${r.value.toFixed(1)} ${r.unit}`;
      const rule =
        deviceOverrides?.[r.deviceId]?.[r.sensorType] ?? thresholds[r.sensorType];
      const limit =
        meta.kind === "boolean"
          ? "Event"
          : rule?.enabled
          ? `${rule.op === "lte" ? "≤" : "≥"} ${rule.value} ${r.unit}`
          : "Edge alarm";
      return `${r.deviceId} · ${meta.label}: ${val} (limit ${limit})`;
    })
    .join("  |  ");
}

function formatOfflineDevice(d: DeviceTelemetry, nowMs: number): string {
  const ageSec = Math.max(0, Math.floor((nowMs - Date.parse(d.lastSeen)) / 1000));
  if (d.linkState === "offline" && ageSec < 60) {
    return `${d.deviceId} (LWT disconnect)`;
  }
  return `${d.deviceId} (${ageSec}s silent)`;
}

export function AlertBanner({
  unacknowledgedAlarms,
  acknowledgedAlarms,
  offlineDevices,
  lowBatteryDevices,
  thresholds,
  deviceOverrides,
  nowMs,
  onAcknowledge,
  acknowledging,
}: AlertBannerProps) {
  if (
    unacknowledgedAlarms.length === 0 &&
    acknowledgedAlarms.length === 0 &&
    offlineDevices.length === 0 &&
    lowBatteryDevices.length === 0
  ) {
    return null;
  }

  return (
    <div className="mb-6 space-y-2">
      {unacknowledgedAlarms.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-alarm/60 bg-status-alarm/15 px-4 py-3 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 motion-safe:animate-pulse rounded-full bg-status-alarm" />
            <div>
              <p className="font-semibold text-status-alarm">
                THRESHOLD ALARM ACTIVE ({unacknowledgedAlarms.length})
              </p>
              <p className="text-xs text-slate-200">
                {formatAlarmList(unacknowledgedAlarms, thresholds, deviceOverrides)}
              </p>
            </div>
          </div>

          <button
            onClick={onAcknowledge}
            disabled={acknowledging}
            className="min-h-[28px] rounded border border-status-alarm/60 bg-panel-bg px-3 py-1.5 text-xs font-medium text-status-alarm transition hover:bg-status-alarm/20 disabled:opacity-50"
          >
            {acknowledging ? "Logging..." : "Acknowledge"}
          </button>
        </div>
      )}

      {acknowledgedAlarms.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warn/40 bg-status-warn/10 px-4 py-2.5 text-xs">
          <div className="flex items-start gap-2.5">
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-status-warn" />
            <div>
              <p className="font-semibold text-status-warn">
                ALARM ACKNOWLEDGED — MONITORING ({acknowledgedAlarms.length})
              </p>
              <p className="text-slate-300">
                {formatAlarmList(acknowledgedAlarms, thresholds, deviceOverrides)}
              </p>
            </div>
          </div>
        </div>
      )}

      {(offlineDevices.length > 0 || lowBatteryDevices.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warn/50 bg-status-warn/10 px-4 py-2.5 text-xs text-status-warn">
          <span>
            {offlineDevices.length > 0 &&
              `Node offline: ${offlineDevices
                .map((d) => formatOfflineDevice(d, nowMs))
                .join(", ")}`}
            {offlineDevices.length > 0 && lowBatteryDevices.length > 0 && "  |  "}
            {lowBatteryDevices.length > 0 &&
              `Low battery (<20%): ${lowBatteryDevices
                .map((d) => `${d.deviceId} (${d.batteryPct?.toFixed(0)}%)`)
                .join(", ")}`}
          </span>
        </div>
      )}
    </div>
  );
}
