"use client";

import { useState, useEffect } from "react";
import type { AuditEvent, SensorReading, ThresholdConfig } from "@/types/sensor";
import { SENSOR_META, SENSOR_TYPES } from "@/types/sensor";

interface OperationsPanelProps {
  events: AuditEvent[];
  recentReadings: SensorReading[];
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

export function OperationsPanel({
  events,
  recentReadings,
  thresholds,
  selectedDeviceId,
  onSaveThresholds,
}: OperationsPanelProps) {
  const [tab, setTab] = useState<TabKey>("events");
  const [draft, setDraft] = useState<ThresholdConfig>(thresholds);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(thresholds);
  }, [thresholds]);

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
                  {recentReadings.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">
                        {new Date(r.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-slate-300">
                        {r.deviceId}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-300">{r.sensorType}</td>
                      <td className="py-1.5 pr-3 text-slate-100">
                        {r.sensorType === "vibration"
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
                  ))}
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-slate-400">Temp max (°C)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={draft.temperatureMax}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, temperatureMax: Number(e.target.value) }))
                    }
                    className="w-full rounded border border-panel-border bg-panel-bg px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-slate-400">Humidity max (%)</span>
                  <input
                    type="number"
                    step="1"
                    value={draft.humidityMax}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, humidityMax: Number(e.target.value) }))
                    }
                    className="w-full rounded border border-panel-border bg-panel-bg px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-slate-400">Water level max (%)</span>
                  <input
                    type="number"
                    step="1"
                    value={draft.waterLevelMax}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, waterLevelMax: Number(e.target.value) }))
                    }
                    className="w-full rounded border border-panel-border bg-panel-bg px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={draft.vibrationAlarm}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, vibrationAlarm: e.target.checked }))
                  }
                />
                Trigger alarm when vibration spike is detected
              </label>

              <div className="flex items-center gap-3">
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
                {SENSOR_TYPES.map((type) => (
                  <li key={type}>
                    <span className="font-medium text-slate-300">
                      {SENSOR_META[type].label}:
                    </span>{" "}
                    {SENSOR_META[type].calibrationNote}
                  </li>
                ))}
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
