"use client";

import { useState, useEffect, useMemo, useRef } from "react";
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
type SeverityFilter = "all" | AuditEvent["severity"];

const TAB_ORDER: TabKey[] = ["events", "telemetry", "settings"];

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
  const tabRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});

  // Event log filters
  const [eventSeverity, setEventSeverity] = useState<SeverityFilter>("all");
  const [eventQuery, setEventQuery] = useState("");

  // Telemetry table filters
  const [telemetrySensor, setTelemetrySensor] = useState<string>("all");
  const [telemetryAlarmsOnly, setTelemetryAlarmsOnly] = useState(false);

  // Threshold form state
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

  const severityCounts = useMemo(() => {
    let alarm = 0;
    let warn = 0;
    let info = 0;
    for (const ev of events) {
      if (ev.severity === "alarm") alarm += 1;
      else if (ev.severity === "warn") warn += 1;
      else info += 1;
    }
    return { all: events.length, alarm, warn, info };
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = eventQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (eventSeverity !== "all" && ev.severity !== eventSeverity) return false;
      if (q) {
        const hay = `${ev.deviceId} ${ev.sensorType ?? ""} ${ev.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, eventSeverity, eventQuery]);

  const filteredReadings = useMemo(() => {
    return recentReadings.filter((r) => {
      if (telemetrySensor !== "all" && r.sensorType !== telemetrySensor) return false;
      if (telemetryAlarmsOnly && !r.alarm) return false;
      return true;
    });
  }, [recentReadings, telemetrySensor, telemetryAlarmsOnly]);

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, current: TabKey) {
    const idx = TAB_ORDER.indexOf(current);
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TAB_ORDER.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TAB_ORDER.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = TAB_ORDER[nextIdx]!;
      setTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  }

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
    <section
      aria-labelledby="operations-heading"
      className="mt-8 rounded-lg border border-panel-border bg-panel-surface"
    >
      <h2 id="operations-heading" className="sr-only">
        Operations, Audit Logs &amp; Threshold Settings
      </h2>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-panel-border px-4 py-3">
        <div
          role="tablist"
          aria-label="Operations views"
          className="flex items-center gap-1 overflow-x-auto whitespace-nowrap"
        >
          {(
            [
              ["events", `Alarm & Event Log (${events.length})`],
              ["telemetry", `Timestamped Readings (${recentReadings.length})`],
              ["settings", "Thresholds & Calibration"],
            ] as Array<[TabKey, string]>
          ).map(([key, label]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                ref={(el) => {
                  tabRefs.current[key] = el;
                }}
                id={`op-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(key)}
                onKeyDown={(e) => handleTabKeyDown(e, key)}
                className={`op-tab min-h-[32px] shrink-0 rounded px-3 py-1.5 text-xs font-medium transition tabular-nums ${
                  active
                    ? "bg-status-ok/15 text-status-ok"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <a
          href={csvHref}
          className="inline-flex min-h-[28px] items-center rounded border border-panel-border px-3 py-1 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
        >
          Export CSV
        </a>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`op-tab-${tab}`}
        className="p-4"
      >
        {tab === "events" && (
          <div className="space-y-3">
            {events.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", `All (${severityCounts.all})`],
                      ["alarm", `Alarm (${severityCounts.alarm})`],
                      ["warn", `Warn (${severityCounts.warn})`],
                      ["info", `Info (${severityCounts.info})`],
                    ] as Array<[SeverityFilter, string]>
                  ).map(([sev, label]) => (
                    <button
                      key={sev}
                      type="button"
                      aria-pressed={eventSeverity === sev}
                      onClick={() => setEventSeverity(sev)}
                      className={`min-h-[26px] rounded border px-2 py-0.5 text-[11px] font-medium transition tabular-nums ${
                        eventSeverity === sev
                          ? "border-status-ok/50 bg-status-ok/15 text-status-ok"
                          : "border-panel-border text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <label htmlFor="event-search" className="sr-only">
                    Filter events
                  </label>
                  <input
                    id="event-search"
                    type="search"
                    value={eventQuery}
                    onChange={(e) => setEventQuery(e.target.value)}
                    placeholder="Search node or message..."
                    className="min-h-[28px] w-48 rounded border border-panel-border bg-panel-bg px-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500"
                  />
                  {(eventQuery || eventSeverity !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setEventQuery("");
                        setEventSeverity("all");
                      }}
                      className="min-h-[28px] rounded border border-panel-border px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}

            {events.length === 0 ? (
              <p className="text-xs text-slate-500">
                No alarm or node events logged yet.
              </p>
            ) : filteredEvents.length === 0 ? (
              <div className="rounded border border-panel-border/60 bg-panel-bg/40 p-4 text-xs text-slate-400">
                No events match the current filter.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Alarm and event log table"
                className="table-wrapper max-h-80 rounded border border-panel-border/60"
              >
                <table className="data-table w-full text-left text-xs">
                  <caption className="sr-only">
                    Chronological alarm triggers, acknowledgements, and node link events
                  </caption>
                  <thead className="border-b border-panel-border text-slate-400">
                    <tr>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Time
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Node
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Severity
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Event
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-panel-border/50">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-panel-bg/40">
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-400 tabular-nums">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-300">
                          {ev.deviceId}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${SEVERITY_CLASS[ev.severity]}`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-200">{ev.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === "telemetry" && (
          <div className="space-y-3">
            {recentReadings.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="telemetry-sensor-filter"
                      className="text-[11px] text-slate-400"
                    >
                      Sensor:
                    </label>
                    <select
                      id="telemetry-sensor-filter"
                      value={telemetrySensor}
                      onChange={(e) => setTelemetrySensor(e.target.value)}
                      className="min-h-[28px] rounded border border-panel-border bg-panel-bg px-2 py-1 font-mono text-[11px] text-slate-200"
                    >
                      <option value="all">All sensors</option>
                      {sensorTypes.map((type) => (
                        <option key={type} value={type}>
                          {getSensorMeta(type, latestBySensor[type]?.unit).label} ({type})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label
                    htmlFor="telemetry-alarms-only"
                    className="inline-flex min-h-[28px] cursor-pointer items-center gap-1.5 text-xs text-slate-300"
                  >
                    <input
                      id="telemetry-alarms-only"
                      type="checkbox"
                      checked={telemetryAlarmsOnly}
                      onChange={(e) => setTelemetryAlarmsOnly(e.target.checked)}
                    />
                    Alarms only
                  </label>
                </div>

                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Showing {filteredReadings.length} of {recentReadings.length} readings
                </span>
              </div>
            )}

            {recentReadings.length === 0 ? (
              <p className="text-xs text-slate-500">No readings recorded yet.</p>
            ) : filteredReadings.length === 0 ? (
              <div className="rounded border border-panel-border/60 bg-panel-bg/40 p-4 text-xs text-slate-400">
                No readings match the selected sensor or alarm filter.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Timestamped sensor readings table"
                className="table-wrapper max-h-80 rounded border border-panel-border/60"
              >
                <table className="data-table w-full text-left text-xs">
                  <caption className="sr-only">
                    Recent timestamped sensor telemetry values and alarm status
                  </caption>
                  <thead className="border-b border-panel-border text-slate-400">
                    <tr>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Timestamp
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Node
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Sensor
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Value
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Raw
                      </th>
                      <th scope="col" className="border-b border-panel-border px-3 py-2 font-medium">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-panel-border/50 font-mono tabular-nums">
                    {filteredReadings.map((r) => {
                      const meta = getSensorMeta(r.sensorType, r.unit);
                      return (
                        <tr key={r.id} className="hover:bg-panel-bg/40">
                          <td className="whitespace-nowrap px-3 py-1.5 text-slate-400">
                            {new Date(r.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-slate-300">
                            {r.deviceId}
                          </td>
                          <td className="px-3 py-1.5 text-slate-300">{r.sensorType}</td>
                          <td className="px-3 py-1.5 text-slate-100">
                            {meta.kind === "boolean"
                              ? r.value >= 1
                                ? "DETECTED"
                                : "Stable"
                              : `${r.value.toFixed(1)} ${r.unit}`}
                          </td>
                          <td className="px-3 py-1.5 text-slate-400">
                            {r.rawValue ?? "—"}
                          </td>
                          <td className="px-3 py-1.5">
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
              </div>
            )}
          </div>
        )}

        {tab === "settings" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-200">
                  Alarm Thresholds, Hysteresis &amp; Debounce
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
                    className="min-h-[28px] rounded border border-panel-border bg-panel-bg px-2 py-1 font-mono text-[11px] text-slate-200"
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
                      className="min-h-[26px] rounded border border-panel-border px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-50"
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
                      <label className="flex min-h-[28px] cursor-pointer items-center gap-2 text-slate-200">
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

                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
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
                                className="min-h-[28px] rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-200"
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
                                className="min-h-[28px] w-16 rounded border border-panel-border bg-panel-surface px-2 py-1 font-mono text-slate-100"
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
                                className="min-h-[28px] w-14 rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-100"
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
                            className="min-h-[28px] w-12 rounded border border-panel-border bg-panel-surface px-1.5 py-1 font-mono text-slate-100"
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
                  className="min-h-[32px] rounded bg-status-ok px-3 py-1.5 font-medium text-panel-bg hover:opacity-90 disabled:opacity-50"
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
                Sensor Calibration &amp; Noise Filtering Notes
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
