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

export function ReadingChart({ sensorType, history, thresholds }: ReadingChartProps) {
  const [smoothed, setSmoothed] = useState(false);
  const meta = getSensorMeta(sensorType, history[0]?.unit);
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

  const { deviceIds, chartData } = useMemo(() => {
    const sorted = [...history].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id
    );
    const ids = Array.from(new Set(sorted.map((r) => r.deviceId))).sort();
    const firstMs = sorted[0] ? Date.parse(sorted[0].timestamp) : 0;
    const lastMs = sorted[sorted.length - 1]
      ? Date.parse(sorted[sorted.length - 1]!.timestamp)
      : 0;
    const multiDaySpan = lastMs - firstMs > 12 * 60 * 60 * 1000;

    // Compute per-device 5-point moving average without mixing across devices.
    const perDeviceWindow = new Map<string, number[]>();
    const rows: Array<Record<string, string | number>> = [];
    let currentBucketMs: number | null = null;
    let currentRow: Record<string, string | number> | null = null;

    for (const r of sorted) {
      let val = r.value;
      if (smoothed && meta.kind === "numeric") {
        const win = perDeviceWindow.get(r.deviceId) ?? [];
        win.push(r.value);
        if (win.length > 5) win.shift();
        perDeviceWindow.set(r.deviceId, win);
        val = Number((win.reduce((sum, x) => sum + x, 0) / win.length).toFixed(2));
      }

      const d = new Date(r.timestamp);
      const timeLabel = multiDaySpan
        ? d.toLocaleString([], {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : d.toLocaleTimeString();

      const bucketMs = Math.floor(Date.parse(r.timestamp) / 1000) * 1000;
      if (
        currentRow !== null &&
        currentBucketMs === bucketMs &&
        currentRow[r.deviceId] === undefined
      ) {
        currentRow[r.deviceId] = val;
      } else {
        currentBucketMs = bucketMs;
        currentRow = {
          time: timeLabel,
          [r.deviceId]: val,
        };
        rows.push(currentRow);
      }
    }

    return { deviceIds: ids, chartData: rows };
  }, [history, smoothed, meta.kind]);

  if (history.length === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-panel-border bg-panel-surface p-4 text-center">
        <h4 className="mb-1 text-sm font-medium text-slate-300">{meta.label} — history</h4>
        <p className="text-xs text-slate-500">Waiting for live readings to chart...</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-panel-border bg-panel-surface p-4">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-medium text-slate-300">{meta.label} — history</h4>
        <div className="flex items-center gap-2">
          {warnLimit !== null && (
            <span className="text-[11px] text-status-warn/80">
              Warn: {opSymbol} {warnLimit}
            </span>
          )}
          {limit !== null && (
            <span className="text-[11px] text-status-alarm/80">
              Limit: {opSymbol} {limit}
            </span>
          )}
          {meta.kind === "numeric" && (
            <button
              type="button"
              onClick={() => setSmoothed((s) => !s)}
              className={`rounded border px-2 py-0.5 text-[11px] transition ${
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

      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#2a3339" />
          <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748b" }} minTickGap={30} />
          <YAxis tick={{ fontSize: 10, fill: "#64748b" }} />
          <Tooltip
            contentStyle={{
              background: "#171d21",
              border: "1px solid #2a3339",
              fontSize: 12,
            }}
          />
          {deviceIds.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
          )}
          {warnLimit !== null && (
            <ReferenceLine y={warnLimit} stroke="#f5a623" strokeDasharray="3 3" strokeOpacity={0.65} />
          )}
          {limit !== null && (
            <ReferenceLine y={limit} stroke="#e5484d" strokeDasharray="4 4" />
          )}
          {hystValue !== null && (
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
