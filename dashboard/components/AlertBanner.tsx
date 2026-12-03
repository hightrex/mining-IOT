"use client";

import type { DeviceTelemetry, SensorReading, ThresholdConfig } from "@/types/sensor";
import { SENSOR_META } from "@/types/sensor";

interface AlertBannerProps {
  activeAlarms: SensorReading[];
  offlineDevices: DeviceTelemetry[];
  lowBatteryDevices: DeviceTelemetry[];
  thresholds: ThresholdConfig;
  onAcknowledge: () => Promise<void>;
  acknowledging: boolean;
}

export function AlertBanner({
  activeAlarms,
  offlineDevices,
  lowBatteryDevices,
  thresholds,
  onAcknowledge,
  acknowledging,
}: AlertBannerProps) {
  if (
    activeAlarms.length === 0 &&
    offlineDevices.length === 0 &&
    lowBatteryDevices.length === 0
  ) {
    return null;
  }

  return (
    <div className="mb-6 space-y-2">
      {activeAlarms.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-alarm/60 bg-status-alarm/15 px-4 py-3 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-status-alarm" />
            <div>
              <p className="font-semibold text-status-alarm">
                THRESHOLD ALARM ACTIVE ({activeAlarms.length})
              </p>
              <p className="text-xs text-slate-200">
                {activeAlarms
                  .map((r) => {
                    const label = SENSOR_META[r.sensorType].label;
                    const val =
                      r.sensorType === "vibration"
                        ? "Vibration Detected"
                        : `${r.value.toFixed(1)} ${r.unit}`;
                    const limit =
                      r.sensorType === "temperature"
                        ? `≥ ${thresholds.temperatureMax} C`
                        : r.sensorType === "humidity"
                        ? `≥ ${thresholds.humidityMax} %`
                        : r.sensorType === "water_level"
                        ? `≥ ${thresholds.waterLevelMax} %`
                        : "Event";
                    return `${r.deviceId} · ${label}: ${val} (limit ${limit})`;
                  })
                  .join("  |  ")}
              </p>
            </div>
          </div>

          <button
            onClick={onAcknowledge}
            disabled={acknowledging}
            className="rounded border border-status-alarm/60 bg-panel-bg px-3 py-1 text-xs font-medium text-status-alarm transition hover:bg-status-alarm/20 disabled:opacity-50"
          >
            {acknowledging ? "Logging..." : "Acknowledge"}
          </button>
        </div>
      )}

      {(offlineDevices.length > 0 || lowBatteryDevices.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warn/50 bg-status-warn/10 px-4 py-2.5 text-xs text-status-warn">
          <span>
            {offlineDevices.length > 0 &&
              `Node offline (>60s silent): ${offlineDevices.map((d) => d.deviceId).join(", ")}`}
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
