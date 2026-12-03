import {
  getSensorMeta,
  getWarningThreshold,
  isPreAlarmWarning,
  type SensorReading,
  type SensorThresholdRule,
  type SensorType,
} from "@/types/sensor";
import { buildSparklineGeometry, computeNumericStats } from "@/lib/dashboardMetrics";
import { AlarmBadge } from "./AlarmBadge";

interface SensorCardProps {
  sensorType: SensorType;
  reading: SensorReading | undefined;
  history?: SensorReading[];
  thresholdRule?: SensorThresholdRule;
  isDeviceOverride?: boolean;
  nodeCount?: number;
  alarmNodeCount?: number;
  nowMs: number;
}

export function SensorCard({
  sensorType,
  reading,
  history = [],
  thresholdRule,
  isDeviceOverride = false,
  nodeCount = 0,
  alarmNodeCount = 0,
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

  const seriesReadings = history
    .filter((r) => r.deviceId === reading.deviceId)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id)
    .slice(-60);

  const stats = meta.kind === "numeric" ? computeNumericStats(seriesReadings) : null;
  const sparkThreshold =
    thresholdRule?.enabled && meta.kind === "numeric" ? thresholdRule.value : null;
  const sparkline =
    meta.kind === "numeric"
      ? buildSparklineGeometry(
          seriesReadings.map((r) => r.value),
          180,
          38,
          4,
          sparkThreshold
        )
      : null;

  const strokeColor = reading.alarm
    ? "#e5484d"
    : warnActive
    ? "#f5a623"
    : "#3ecf8e";

  const deltaLabel =
    stats && stats.delta !== null
      ? `${stats.delta > 0 ? "+" : ""}${stats.delta.toFixed(1)}`
      : null;

  const boolEvents =
    meta.kind === "boolean" ? seriesReadings.filter((r) => r.value >= 1).length : 0;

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
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-slate-300">{meta.label}</h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="truncate font-mono text-xs text-slate-500">
              {reading.deviceId}
            </span>
            {nodeCount > 1 && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  alarmNodeCount > 0
                    ? "bg-status-alarm/15 text-status-alarm"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {alarmNodeCount > 0
                  ? `${alarmNodeCount}/${nodeCount} alarm`
                  : `${nodeCount} nodes`}
              </span>
            )}
          </div>
        </div>
        <AlarmBadge alarm={reading.alarm} warn={warnActive} />
      </div>

      <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
        <p className="font-mono text-3xl font-semibold text-slate-100">{displayValue}</p>
        {deltaLabel !== null && (
          <span
            className={`font-mono text-xs ${
              stats && stats.delta !== null && stats.delta > 0
                ? "text-status-warn"
                : stats && stats.delta !== null && stats.delta < 0
                ? "text-sky-400"
                : "text-slate-500"
            }`}
            title="Change from previous sample"
          >
            {deltaLabel}
          </span>
        )}
      </div>

      {meta.kind === "numeric" && sparkline && stats && (
        <div className="mt-2.5">
          <svg
            role="img"
            aria-label={`${meta.label} trend: ${stats.min.toFixed(1)} to ${stats.max.toFixed(1)} ${reading.unit} across ${stats.count} readings`}
            viewBox="0 0 180 38"
            className="h-9 w-full overflow-visible"
            preserveAspectRatio="none"
          >
            <title>
              {`${meta.label}: min ${stats.min.toFixed(1)}, avg ${stats.avg.toFixed(1)}, max ${stats.max.toFixed(1)} ${reading.unit}`}
            </title>
            {sparkline.thresholdY !== null && (
              <line
                x1={4}
                x2={176}
                y1={sparkline.thresholdY}
                y2={sparkline.thresholdY}
                stroke="#e5484d"
                strokeWidth="1"
                strokeDasharray="3 3"
                strokeOpacity={0.6}
              />
            )}
            <path d={sparkline.areaPath} fill={strokeColor} fillOpacity={0.12} />
            <polyline
              fill="none"
              stroke={strokeColor}
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={sparkline.polylinePoints}
            />
            <circle
              cx={sparkline.lastPoint.x}
              cy={sparkline.lastPoint.y}
              r={2.5}
              fill={strokeColor}
            />
          </svg>
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
            <span>Min {stats.min.toFixed(1)}</span>
            <span>Avg {stats.avg.toFixed(1)}</span>
            <span>Max {stats.max.toFixed(1)}</span>
          </div>
        </div>
      )}

      {meta.kind === "boolean" && seriesReadings.length >= 2 && (
        <div className="mt-2.5">
          <svg
            role="img"
            aria-label={`${meta.label}: ${boolEvents} triggers across last ${seriesReadings.length} samples`}
            viewBox="0 0 180 24"
            className="h-6 w-full"
            preserveAspectRatio="none"
          >
            <title>{`${meta.label}: ${boolEvents} triggers in ${seriesReadings.length} samples`}</title>
            <line x1={2} x2={178} y1={18} y2={18} stroke="#2a3339" strokeWidth="1.5" />
            {seriesReadings.map((r, idx) => {
              const x = 4 + (idx / Math.max(1, seriesReadings.length - 1)) * 172;
              const active = r.value >= 1;
              return (
                <line
                  key={r.id}
                  x1={x}
                  x2={x}
                  y1={active ? 4 : 14}
                  y2={18}
                  stroke={active ? "#e5484d" : "#3ecf8e"}
                  strokeWidth={active ? 2.5 : 1.5}
                  strokeOpacity={active ? 0.95 : 0.45}
                />
              );
            })}
          </svg>
          <p className="mt-1 font-mono text-[10px] text-slate-500 tabular-nums">
            {boolEvents} {boolEvents === 1 ? "trigger" : "triggers"} · last {seriesReadings.length} pts
          </p>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-3 font-mono text-xs text-slate-400 tabular-nums">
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
      <p className="mt-2 text-xs text-slate-500 tabular-nums" title={meta.calibrationNote}>
        {ageSec}s ago · {new Date(reading.timestamp).toLocaleTimeString()}
      </p>
    </div>
  );
}
