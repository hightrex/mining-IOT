"use client";

import { useState, useMemo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
  Legend,
} from "recharts";
import {
  getSensorMeta,
  getWarningThreshold,
  type SensorReading,
  type SensorType,
  type ThresholdConfig,
} from "@/types/sensor";
import { computeNumericStats } from "@/lib/dashboardMetrics";

interface ReadingChartProps {
  sensorType: SensorType;
  history: SensorReading[];
  thresholds: ThresholdConfig;
}

const SERIES_COLORS = [
  "#3ecf8e",
  "#38bdf8",
  "#f5a623",
  "#c084fc",
  "#fb7185",
  "#a3e635",
];

function formatAxisTime(tsMs: number, multiDaySpan: boolean): string {
  const d = new Date(tsMs);
  if (multiDaySpan) {
    return d.toLocaleString([], {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ReadingChart({ sensorType, history, thresholds }: ReadingChartProps) {
  const [smoothed, setSmoothed] = useState(false);
  const [showLimits, setShowLimits] = useState(true);
  const unit = history[0]?.unit;
  const meta = getSensorMeta(sensorType, unit);
  const rule = thresholds[sensorType];
  const limit =
    rule?.enabled && meta.kind === "numeric" ? rule.value : null;
  const opSymbol = rule?.op === "lte" ? "≤" : "≥";
  const warnLimit =
    meta.kind === "numeric" ? getWarningThreshold(rule, meta.warningMargin) : null;
  const hyst = rule?.hysteresis ?? 0;
  const hystValue =
    limit !== null && hyst > 0
      ? rule?.op === "lte"
        ? limit + hyst
        : limit - hyst
      : null;

  const { deviceIds, chartData, multiDaySpan } = useMemo(() => {
    const sorted = [...history].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id
    );
    const ids = Array.from(new Set(sorted.map((r) => r.deviceId))).sort();
    const firstMs = sorted[0] ? Date.parse(sorted[0].timestamp) : 0;
    const lastMs = sorted[sorted.length - 1]
      ? Date.parse(sorted[sorted.length - 1]!.timestamp)
      : 0;
    const isMultiDay = lastMs - firstMs > 12 * 60 * 60 * 1000;

    // Compute per-device 5-point moving average without mixing across devices.
    const perDeviceWindow = new Map<string, number[]>();
    const rows: Array<Record<string, number>> = [];
    let currentBucketMs: number | null = null;
    let currentRow: Record<string, number> | null = null;

    for (const r of sorted) {
      let val = r.value;
      if (smoothed && meta.kind === "numeric") {
        const win = perDeviceWindow.get(r.deviceId) ?? [];
        win.push(r.value);
        if (win.length > 5) win.shift();
        perDeviceWindow.set(r.deviceId, win);
        val = Number((win.reduce((sum, x) => sum + x, 0) / win.length).toFixed(2));
      }

      const rawTsMs = Date.parse(r.timestamp);
      const bucketMs = Number.isFinite(rawTsMs)
        ? Math.floor(rawTsMs / 1000) * 1000
        : Date.now();

      if (
        currentRow !== null &&
        currentBucketMs === bucketMs &&
        currentRow[r.deviceId] === undefined
      ) {
        currentRow[r.deviceId] = val;
      } else {
        currentBucketMs = bucketMs;
        currentRow = {
          tsMs: bucketMs,
          [r.deviceId]: val,
        };
        rows.push(currentRow);
      }
    }

    return { deviceIds: ids, chartData: rows, multiDaySpan: isMultiDay };
  }, [history, smoothed, meta.kind]);

  const stats = useMemo(
    () => (meta.kind === "numeric" ? computeNumericStats(history) : null),
    [history, meta.kind]
  );

  const booleanTriggerCount = useMemo(
    () => (meta.kind === "boolean" ? history.filter((r) => r.value >= 1).length : 0),
    [history, meta.kind]
  );

  if (history.length === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-panel-border bg-panel-surface p-4 text-center">
        <h3 className="mb-1 text-sm font-medium text-slate-300">{meta.label} — history</h3>
        <p className="text-xs text-slate-500">Waiting for live readings to chart...</p>
      </div>
    );
  }

  const displayUnit = unit ?? meta.unit;
  const hasAnyLimit = limit !== null || warnLimit !== null;

  return (
    <div className="rounded-lg border border-panel-border bg-panel-surface p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-slate-300">{meta.label} — history</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {warnLimit !== null && showLimits && (
            <span className="text-[11px] text-status-warn/80 tabular-nums">
              Warn: {opSymbol} {warnLimit}
            </span>
          )}
          {limit !== null && showLimits && (
            <span className="text-[11px] text-status-alarm/80 tabular-nums">
              Limit: {opSymbol} {limit}
            </span>
          )}
          {hasAnyLimit && (
            <button
              type="button"
              aria-pressed={showLimits}
              onClick={() => setShowLimits((v) => !v)}
              className={`min-h-[26px] rounded border px-2 py-0.5 text-[11px] transition ${
                showLimits
                  ? "border-status-warn/50 bg-status-warn/10 text-status-warn"
                  : "border-panel-border text-slate-400 hover:text-slate-200"
              }`}
            >
              Limits
            </button>
          )}
          {meta.kind === "numeric" && (
            <button
              type="button"
              aria-pressed={smoothed}
              onClick={() => setSmoothed((s) => !s)}
              className={`min-h-[26px] rounded border px-2 py-0.5 text-[11px] transition ${
                smoothed
                  ? "border-status-ok/50 bg-status-ok/15 text-status-ok"
                  : "border-panel-border text-slate-400 hover:text-slate-200"
              }`}
            >
              {smoothed ? "5-pt Avg" : "Raw"}
            </button>
          )}
        </div>
      </div>

      <p className="mb-2 font-mono text-[11px] text-slate-500 tabular-nums">
        {meta.kind === "numeric" && stats
          ? `Min ${stats.min.toFixed(1)} · Avg ${stats.avg.toFixed(1)} · Max ${stats.max.toFixed(1)} ${displayUnit} · ${stats.count} pts`
          : `${booleanTriggerCount} ${booleanTriggerCount === 1 ? "event" : "events"} · ${history.length} pts`}
      </p>

      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#2a3339" />
          <XAxis
            dataKey="tsMs"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(ts) => formatAxisTime(Number(ts), multiDaySpan)}
            tick={{ fontSize: 10, fill: "#64748b" }}
            minTickGap={36}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#64748b" }}
            width={42}
            domain={meta.kind === "boolean" ? [0, 1] : ["auto", "auto"]}
          />
          <Tooltip
            labelFormatter={(ts) => new Date(Number(ts)).toLocaleString()}
            formatter={(val) =>
              meta.kind === "boolean"
                ? Number(val) >= 1
                  ? "DETECTED"
                  : "Stable"
                : `${Number(val).toFixed(1)} ${displayUnit}`
            }
            contentStyle={{
              background: "#171d21",
              border: "1px solid #2a3339",
              fontSize: 12,
            }}
          />
          {deviceIds.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
          )}
          {showLimits && warnLimit !== null && (
            <ReferenceLine y={warnLimit} stroke="#f5a623" strokeDasharray="3 3" strokeOpacity={0.65} />
          )}
          {showLimits && limit !== null && (
            <ReferenceLine y={limit} stroke="#e5484d" strokeDasharray="4 4" />
          )}
          {showLimits && hystValue !== null && (
            <ReferenceLine y={hystValue} stroke="#38bdf8" strokeDasharray="2 4" strokeOpacity={0.6} />
          )}
          {deviceIds.map((devId, idx) => (
            <Line
              key={devId}
              type={meta.kind === "boolean" ? "stepAfter" : "monotone"}
              dataKey={devId}
              name={devId}
              stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
              connectNulls
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
