"use client";

import { useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import type { SensorReading, SensorType, ThresholdConfig } from "@/types/sensor";
import { SENSOR_META } from "@/types/sensor";

interface ReadingChartProps {
  sensorType: SensorType;
  history: SensorReading[];
  thresholds: ThresholdConfig;
}

function getThresholdValue(type: SensorType, t: ThresholdConfig): number | null {
  switch (type) {
    case "temperature":
      return t.temperatureMax;
    case "humidity":
      return t.humidityMax;
    case "water_level":
      return t.waterLevelMax;
    case "vibration":
      return null;
  }
}

export function ReadingChart({ sensorType, history, thresholds }: ReadingChartProps) {
  const [smoothed, setSmoothed] = useState(false);
  const meta = SENSOR_META[sensorType];
  const limit = getThresholdValue(sensorType, thresholds);

  if (history.length === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-panel-border bg-panel-surface p-4 text-center">
        <h4 className="mb-1 text-sm font-medium text-slate-300">{meta.label} — history</h4>
        <p className="text-xs text-slate-500">Waiting for live readings to chart...</p>
      </div>
    );
  }

  const data = history.map((r, idx) => {
    let val = r.value;
    if (smoothed && sensorType !== "vibration") {
      const start = Math.max(0, idx - 4);
      const slice = history.slice(start, idx + 1);
      val = Number(
        (slice.reduce((sum, item) => sum + item.value, 0) / slice.length).toFixed(2)
      );
    }
    return {
      time: new Date(r.timestamp).toLocaleTimeString(),
      value: val,
    };
  });

  return (
    <div className="rounded-lg border border-panel-border bg-panel-surface p-4">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-medium text-slate-300">{meta.label} — history</h4>
        <div className="flex items-center gap-2">
          {limit !== null && (
            <span className="text-[11px] text-status-alarm/80">Limit: {limit}</span>
          )}
          {sensorType !== "vibration" && (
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
        <LineChart data={data}>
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
          {limit !== null && (
            <ReferenceLine y={limit} stroke="#e5484d" strokeDasharray="4 4" />
          )}
          <Line
            type={sensorType === "vibration" ? "stepAfter" : "monotone"}
            dataKey="value"
            stroke="#3ecf8e"
            dot={false}
            strokeWidth={2}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
