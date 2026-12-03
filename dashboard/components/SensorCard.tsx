import {
  getSensorMeta,
  getWarningThreshold,
  isPreAlarmWarning,
  type SensorReading,
  type SensorThresholdRule,
  type SensorType,
} from "@/types/sensor";
import { AlarmBadge } from "./AlarmBadge";

interface SensorCardProps {
  sensorType: SensorType;
  reading: SensorReading | undefined;
  thresholdRule?: SensorThresholdRule;
  isDeviceOverride?: boolean;
  nowMs: number;
}

export function SensorCard({
  sensorType,
  reading,
  thresholdRule,
  isDeviceOverride = false,
  nowMs,
}: SensorCardProps) {
  const meta = getSensorMeta(sensorType, reading?.unit);

  if (!reading) {
    return (
      <div className="rounded-lg border border-panel-border bg-panel-surface p-5">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h3 className="text-sm font-medium text-slate-300">{meta.label}</h3>
            <p className="mt-0.5 text-xs text-slate-500">No device yet</p>
          </div>
        </div>
        <p className="font-mono text-2xl font-semibold text-slate-500">--</p>
        <p className="mt-3 text-xs text-slate-500">{meta.useCase}</p>
        <p className="mt-2 text-xs text-slate-600">Waiting for first live reading...</p>
      </div>
    );
  }

  const displayValue =
    meta.kind === "boolean"
      ? reading.value >= 1
        ? "Event detected"
        : "Stable"
      : `${reading.value.toFixed(1)} ${reading.unit}`;

  const ageSec = Math.max(0, Math.floor((nowMs - Date.parse(reading.timestamp)) / 1000));
  const opSymbol =
    thresholdRule?.op === "lte" ? "≤" : thresholdRule?.op === "eq" ? "=" : "≥";
  const warnActive =
    meta.kind === "numeric" &&
    isPreAlarmWarning(reading.value, thresholdRule, reading.alarm, meta.warningMargin);
  const warnThreshold =
    meta.kind === "numeric"
      ? getWarningThreshold(thresholdRule, meta.warningMargin)
      : null;

  return (
    <div
      className={`rounded-lg border p-5 transition ${
        reading.alarm
          ? "border-status-alarm/50 bg-status-alarm/5"
          : warnActive
          ? "border-status-warn/50 bg-status-warn/5"
          : "border-panel-border bg-panel-surface"
      }`}
    >
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h3 className="text-sm font-medium text-slate-300">{meta.label}</h3>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{reading.deviceId}</p>
        </div>
        <AlarmBadge alarm={reading.alarm} warn={warnActive} />
      </div>

      <p className="font-mono text-3xl font-semibold text-slate-100">{displayValue}</p>

      <div className="mt-1 flex flex-wrap items-center gap-x-3 font-mono text-xs text-slate-400">
        {reading.rawValue !== null && reading.rawValue !== undefined && (
          <span>Raw: {reading.rawValue}</span>
        )}
        {warnThreshold !== null && (
          <span className="text-status-warn/90">
            Warn: {opSymbol} {warnThreshold} {reading.unit}
          </span>
        )}
        {thresholdRule?.enabled && meta.kind === "numeric" && (
          <span>
            Limit: {opSymbol} {thresholdRule.value} {reading.unit}
            {(thresholdRule.hysteresis ?? 0) > 0 && ` (±${thresholdRule.hysteresis})`}
            {(thresholdRule.debounceCount ?? 1) > 1 && ` · ${thresholdRule.debounceCount}x`}
            {isDeviceOverride && " · Node"}
          </span>
        )}
        {thresholdRule?.enabled && meta.kind === "boolean" && (thresholdRule.debounceCount ?? 1) > 1 && (
          <span>Debounce: {thresholdRule.debounceCount}x{isDeviceOverride ? " · Node" : ""}</span>
        )}
      </div>

      <p className="mt-3 text-xs text-slate-500">{meta.useCase}</p>
      <p className="mt-2 text-xs text-slate-500" title={meta.calibrationNote}>
        {ageSec}s ago · {new Date(reading.timestamp).toLocaleTimeString()}
      </p>
    </div>
  );
}
