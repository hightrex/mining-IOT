"use client";

import { useState, useEffect } from "react";
import {
  getSensorMeta,
  type AuditEvent,
  type SensorReading,
  type SensorThresholdRule,
  type SensorType,
  type ThresholdConfig,
  type ThresholdOp,
} from "@/types/sensor";

interface OperationsPanelProps {
  events: AuditEvent[];
  recentReadings: SensorReading[];
  sensorTypes: SensorType[];
  latestBySensor: Partial<Record<SensorType, SensorReading>>;
  thresholds: ThresholdConfig;
  selectedDeviceId: string | null;
  onSaveThresholds: (next: ThresholdConfig) => Promise<void>;
}

type TabKey = "events" | "telemetry" | "settings";

const SEVERITY_CLASS: Record<AuditEvent["severity"], string> = {
  alarm: "bg-status-alarm/15 text-status-alarm",
  warn: "bg-status-warn/15 text-status-warn",
  info: "bg-slate-700/40 text-slate-300",
};

function buildDraft(
  thresholds: ThresholdConfig,
  sensorTypes: SensorType[],
  latestBySensor: Partial<Record<SensorType, SensorReading>>
): ThresholdConfig {
  const next: ThresholdConfig = { ...thresholds };
  for (const type of sensorTypes) {
    if (!next[type]) {
      const meta = getSensorMeta(type, latestBySensor[type]?.unit);
      next[type] = meta.defaultThreshold ?? {
        enabled: false,
        op: meta.kind === "boolean" ? "eq" : "gte",
        value: meta.kind === "boolean" ? 1 : 0,
      };
    }
  }
  return next;
}

export function OperationsPanel({
  events,
  recentReadings,
  sensorTypes,
  latestBySensor,
  thresholds,
  selectedDeviceId,
  onSaveThresholds,
}: OperationsPanelProps) {
  const [tab, setTab] = useState<TabKey>("events");
  const [draft, setDraft] = useState<ThresholdConfig>(() =>
    buildDraft(thresholds, sensorTypes, latestBySensor)
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(buildDraft(thresholds, sensorTypes, latestBySensor));
  }, [thresholds, sensorTypes, latestBySensor]);

  function updateRule(type: SensorType, patch: Partial<SensorThresholdRule>) {
    setDraft((prev) => {
      const meta = getSensorMeta(type, latestBySensor[type]?.unit);
      const current: SensorThresholdRule = prev[type] ?? {
        enabled: false,
        op: meta.kind === "boolean" ? "eq" : "gte",
        value: meta.kind === "boolean" ? 1 : 0,
      };
      return {
        ...prev,
        [type]: { ...current, ...patch },
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    await onSaveThresholds(draft);
    setSaving(false);
    setSavedMsg("Thresholds saved and applied to incoming readings.");
  }

  const csvHref = selectedDeviceId
    ? `/api/readings?format=csv&limit=500&deviceId=${encodeURIComponent(selectedDeviceId)}`
    : `/api/readings?format=csv&limit=500`;

  return (
    <section className="mt-8 rounded-lg border border-panel-border bg-panel-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-panel-border px-4 py-3">
        <div className="flex items-center gap-2">
          {(
            [
              ["events", `Alarm & Event Log (${events.length})`],
              ["telemetry", `Timestamped Readings (${recentReadings.length})`],
              ["settings", "Thresholds & Calibration"],
            ] as Array<[TabKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition ${
                tab === key
                  ? "bg-status-ok/15 text-status-ok"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <a
          href={csvHref}
          className="rounded border border-panel-border px-3 py-1 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
        >
          Export CSV
        </a>
      </div>

      <div className="p-4">
        {tab === "events" && (
          <div className="max-h-72 overflow-y-auto">
            {events.length === 0 ? (
              <p className="text-xs text-slate-500">
                No alarm or node events logged yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-panel-border text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Node</th>
                    <th className="py-2 pr-3">Severity</th>
                    <th className="py-2">Event</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-panel-border/50">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="whitespace-nowrap py-2 pr-3 font-mono text-slate-400">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 font-mono text-slate-300">
                        {ev.deviceId}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${SEVERITY_CLASS[ev.severity]}`}
                        >
                          {ev.severity}
                        </span>
                      </td>
                      <td className="py-2 text-slate-200">{ev.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "telemetry" && (
          <div className="max-h-72 overflow-y-auto">
            {recentReadings.length === 0 ? (
              <p className="text-xs text-slate-500">No readings recorded yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-panel-border text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Node</th>
                    <th className="py-2 pr-3">Sensor</th>
                    <th className="py-2 pr-3">Value</th>
                    <th className="py-2 pr-3">Raw</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-panel-border/50 font-mono">
                  {recentReadings.map((r) => {
                    const meta = getSensorMeta(r.sensorType, r.unit);
                    return (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">
                          {new Date(r.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-slate-300">
                          {r.deviceId}
                        </td>
                        <td className="py-1.5 pr-3 text-slate-300">{r.sensorType}</td>
                        <td className="py-1.5 pr-3 text-slate-100">
                          {meta.kind === "boolean"
                            ? r.value >= 1
                              ? "DETECTED"
                              : "Stable"
                            : `${r.value.toFixed(1)} ${r.unit}`}
                        </td>
                        <td className="py-1.5 pr-3 text-slate-400">
                          {r.rawValue ?? "—"}
                        </td>
                        <td className="py-1.5">
                          <span
                            className={
                              r.alarm ? "text-status-alarm" : "text-status-ok"
                            }
                          >
                            {r.alarm ? "ALARM" : "OK"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "settings" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              <h3 className="font-semibold text-slate-200">
                Server-Side Alarm Thresholds
              </h3>

              <div className="space-y-2">
                {sensorTypes.map((type) => {
                  const meta = getSensorMeta(type, latestBySensor[type]?.unit);
                  const rule = draft[type] ?? {
                    enabled: false,
                    op: meta.kind === "boolean" ? "eq" : "gte",
                    value: meta.kind === "boolean" ? 1 : 0,
                  };
                  const displayUnit = latestBySensor[type]?.unit ?? meta.unit;

                  return (
                    <div
                      key={type}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-panel-border/80 bg-panel-bg/60 px-3 py-2"
                    >
                      <label className="flex items-center gap-2 text-slate-200">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            updateRule(type, { enabled: e.target.checked })
                          }
                        />
                        <span className="font-medium">{meta.label}</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          ({type})
                        </span>
                      </label>

                      {meta.kind === "boolean" ? (
                        <span className="font-mono text-[11px] text-slate-400">
                          Alarm on active state
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`${meta.label} comparison`}
                            value={rule.op}
                            onChange={(e) =>
                              updateRule(type, { op: e.target.value as ThresholdOp })
                            }
                            className="rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-200"
                          >
                            <option value="gte">≥</option>
                            <option value="lte">≤</option>
                          </select>
                          <input
                            aria-label={`${meta.label} threshold value`}
                            type="number"
                            step={meta.step ?? 0.5}
                            value={rule.value}
                            onChange={(e) =>
                              updateRule(type, { value: Number(e.target.value) })
                            }
                            className="w-20 rounded border border-panel-border bg-panel-surface px-2 py-1 font-mono text-slate-100"
                          />
                          {displayUnit && (
                            <span className="w-8 font-mono text-slate-400">
                              {displayUnit}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded bg-status-ok px-3 py-1.5 font-medium text-panel-bg hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Thresholds"}
                </button>
                {savedMsg && <span className="text-status-ok">{savedMsg}</span>}
              </div>
            </form>

            <div className="space-y-2 text-xs">
              <h3 className="font-semibold text-slate-200">
                Sensor Calibration & Noise Filtering Notes
              </h3>
              <ul className="space-y-1.5 text-slate-400">
                {sensorTypes.map((type) => {
                  const meta = getSensorMeta(type, latestBySensor[type]?.unit);
                  return (
                    <li key={type}>
                      <span className="font-medium text-slate-300">
                        {meta.label}:
                      </span>{" "}
                      {meta.calibrationNote}
                    </li>
                  );
                })}
              </ul>
              <p className="pt-1 text-[11px] text-slate-500">
                External alerts: set <code className="text-slate-300">ALERT_WEBHOOK_URL</code> or{" "}
                <code className="text-slate-300">TELEGRAM_BOT_TOKEN</code> +{" "}
                <code className="text-slate-300">TELEGRAM_CHAT_ID</code> in{" "}
                <code className="text-slate-300">.env.local</code>.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
