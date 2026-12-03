"use client";

import { useState, useEffect } from "react";
import {
  getSensorMeta,
  type AuditEvent,
  type DeviceTelemetry,
  type DeviceThresholdOverrides,
  type HistoryWindow,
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
  devices: DeviceTelemetry[];
  thresholds: ThresholdConfig;
  deviceOverrides: DeviceThresholdOverrides;
  selectedDeviceId: string | null;
  historyWindow?: HistoryWindow;
  onSaveThresholds: (
    scope: string,
    next: ThresholdConfig,
    clearOverride?: boolean
  ) => Promise<{ ok: boolean; mqttPublished?: boolean; error?: string }>;
}

type TabKey = "events" | "telemetry" | "settings";

const SEVERITY_CLASS: Record<AuditEvent["severity"], string> = {
  alarm: "bg-status-alarm/15 text-status-alarm",
  warn: "bg-status-warn/15 text-status-warn",
  info: "bg-slate-700/40 text-slate-300",
};

function buildDraft(
  thresholds: ThresholdConfig,
  deviceOverrides: DeviceThresholdOverrides,
  scope: string,
  sensorTypes: SensorType[],
  latestBySensor: Partial<Record<SensorType, SensorReading>>
): ThresholdConfig {
  const base =
    scope !== "global" && deviceOverrides[scope]
      ? { ...thresholds, ...deviceOverrides[scope] }
      : thresholds;
  const next: ThresholdConfig = { ...base };
  for (const type of sensorTypes) {
    if (!next[type]) {
      const meta = getSensorMeta(type, latestBySensor[type]?.unit);
      next[type] = meta.defaultThreshold ?? {
        enabled: false,
        op: meta.kind === "boolean" ? "eq" : "gte",
        value: meta.kind === "boolean" ? 1 : 0,
        hysteresis: 0,
        debounceCount: 1,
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
  devices,
  thresholds,
  deviceOverrides,
  selectedDeviceId,
  historyWindow = "live",
  onSaveThresholds,
}: OperationsPanelProps) {
  const [tab, setTab] = useState<TabKey>("events");
  const [editScope, setEditScope] = useState<string>(selectedDeviceId ?? "global");
  const [draft, setDraft] = useState<ThresholdConfig>(() =>
    buildDraft(thresholds, deviceOverrides, selectedDeviceId ?? "global", sensorTypes, latestBySensor)
  );
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  useEffect(() => {
    setEditScope(selectedDeviceId ?? "global");
  }, [selectedDeviceId]);

  useEffect(() => {
    setDraft(
      buildDraft(thresholds, deviceOverrides, editScope, sensorTypes, latestBySensor)
    );
  }, [thresholds, deviceOverrides, editScope, sensorTypes, latestBySensor]);

  function updateRule(type: SensorType, patch: Partial<SensorThresholdRule>) {
    setDraft((prev) => {
      const meta = getSensorMeta(type, latestBySensor[type]?.unit);
      const current: SensorThresholdRule = prev[type] ?? {
        enabled: false,
        op: meta.kind === "boolean" ? "eq" : "gte",
        value: meta.kind === "boolean" ? 1 : 0,
        hysteresis: 0,
        debounceCount: 1,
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
    setSaveStatus(null);
    const res = await onSaveThresholds(editScope, draft, false);
    setSaving(false);
    if (!res.ok) {
      setSaveStatus({
        ok: false,
        text: `Failed to save thresholds: ${res.error ?? "server error"}`,
      });
      return;
    }
    setSaveStatus({
      ok: true,
      text: res.mqttPublished
        ? "Thresholds saved & published to MQTT retained config."
        : "Thresholds saved to server DB (MQTT broker not connected).",
    });
  }

  async function handleClearOverride() {
    if (editScope === "global") return;
    setSaving(true);
    setSaveStatus(null);
    const res = await onSaveThresholds(editScope, draft, true);
    setSaving(false);
    if (!res.ok) {
      setSaveStatus({
        ok: false,
        text: `Failed to clear override: ${res.error ?? "server error"}`,
      });
      return;
    }
    setSaveStatus({
      ok: true,
      text: res.mqttPublished
        ? `Cleared override for ${editScope} & synced MQTT retained config.`
        : `Cleared override for ${editScope}; reverted to global defaults.`,
    });
  }

  const hasNodeOverride = editScope !== "global" && Boolean(deviceOverrides[editScope]);

  const csvParams = new URLSearchParams({
    format: "csv",
    limit: "500",
  });
  if (selectedDeviceId) csvParams.set("deviceId", selectedDeviceId);
  if (historyWindow !== "live") csvParams.set("window", historyWindow);
  const csvHref = `/api/readings?${csvParams.toString()}`;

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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-200">
                  Alarm Thresholds, Hysteresis & Debounce
                </h3>

                <div className="flex items-center gap-2">
                  <label htmlFor="threshold-scope" className="text-[11px] text-slate-400">
                    Scope:
                  </label>
                  <select
                    id="threshold-scope"
                    value={editScope}
                    onChange={(e) => {
                      setEditScope(e.target.value);
                      setSaveStatus(null);
                    }}
                    className="rounded border border-panel-border bg-panel-bg px-2 py-1 font-mono text-[11px] text-slate-200"
                  >
                    <option value="global">Global Defaults</option>
                    {devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.deviceId}
                        {deviceOverrides[d.deviceId] ? " (override)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editScope !== "global" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-panel-border/70 bg-panel-bg/40 px-3 py-1.5 text-[11px]">
                  <span className="text-slate-400">
                    {hasNodeOverride ? (
                      <>
                        Editing <span className="font-mono text-status-warn">custom override</span>{" "}
                        for <span className="font-mono text-slate-200">{editScope}</span>
                      </>
                    ) : (
                      <>
                        <span className="font-mono text-slate-200">{editScope}</span> currently
                        inherits Global Defaults — saving creates a node override.
                      </>
                    )}
                  </span>
                  {hasNodeOverride && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleClearOverride}
                      className="rounded border border-panel-border px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-50"
                    >
                      Reset to Global
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-2">
                {sensorTypes.map((type) => {
                  const meta = getSensorMeta(type, latestBySensor[type]?.unit);
                  const rule = draft[type] ?? {
                    enabled: false,
                    op: meta.kind === "boolean" ? "eq" : "gte",
                    value: meta.kind === "boolean" ? 1 : 0,
                    hysteresis: 0,
                    debounceCount: 1,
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

                      <div className="flex flex-wrap items-center gap-2">
                        {meta.kind === "boolean" ? (
                          <span className="font-mono text-[11px] text-slate-400">
                            Active = 1
                          </span>
                        ) : (
                          <>
                            <div className="flex items-center gap-1">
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
                                className="w-16 rounded border border-panel-border bg-panel-surface px-2 py-1 font-mono text-slate-100"
                              />
                              {displayUnit && (
                                <span className="w-7 font-mono text-slate-400">
                                  {displayUnit}
                                </span>
                              )}
                            </div>

                            <label
                              className="flex items-center gap-1 text-[11px] text-slate-400"
                              title="Deadband before clearing an active alarm"
                            >
                              <span>Hyst</span>
                              <input
                                aria-label={`${meta.label} hysteresis`}
                                type="number"
                                min={0}
                                step={meta.step ?? 0.5}
                                value={rule.hysteresis ?? 0}
                                onChange={(e) =>
                                  updateRule(type, {
                                    hysteresis: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="w-14 rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-100"
                              />
                            </label>
                          </>
                        )}

                        <label
                          className="flex items-center gap-1 text-[11px] text-slate-400"
                          title="Consecutive breaching polls required to trigger alarm"
                        >
                          <span>Samples</span>
                          <input
                            aria-label={`${meta.label} debounce samples`}
                            type="number"
                            min={1}
                            max={20}
                            step={1}
                            value={rule.debounceCount ?? 1}
                            onChange={(e) =>
                              updateRule(type, {
                                debounceCount: Math.max(
                                  1,
                                  Math.min(20, Math.floor(Number(e.target.value) || 1))
                                ),
                              })
                            }
                            className="w-12 rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-100"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded bg-status-ok px-3 py-1.5 font-medium text-panel-bg hover:opacity-90 disabled:opacity-50"
                >
                  {saving
                    ? "Saving..."
                    : editScope === "global"
                    ? "Save Global Thresholds"
                    : `Save ${editScope} Override`}
                </button>
                {saveStatus && (
                  <span
                    role={saveStatus.ok ? "status" : "alert"}
                    className={saveStatus.ok ? "text-status-ok" : "text-status-alarm"}
                  >
                    {saveStatus.text}
                  </span>
                )}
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
