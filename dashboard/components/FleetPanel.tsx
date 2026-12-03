"use client";

import type { DeviceStatus, DeviceTelemetry } from "@/types/sensor";
import { getDeviceLiveStatus } from "@/lib/dashboardMetrics";

interface FleetPanelProps {
  devices: DeviceTelemetry[];
  selectedDeviceId: string | null;
  onSelectDevice: (deviceId: string | null) => void;
  alarmCountByDevice: Record<string, number>;
  nowMs: number;
}

function formatAge(lastSeenIso: string, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - Date.parse(lastSeenIso)) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m ago`;
}

function formatUptime(uptimeS: number | null): string {
  if (uptimeS === null) return "—";
  if (uptimeS < 60) return `${uptimeS}s`;
  const m = Math.floor(uptimeS / 60);
  if (m < 60) return `${m}m ${uptimeS % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function rssiLabel(rssi: number | null): string {
  if (rssi === null) return "USB / Local";
  if (rssi >= -60) return `${rssi} dBm (Strong)`;
  if (rssi >= -75) return `${rssi} dBm (Good)`;
  return `${rssi} dBm (Weak)`;
}

const STATUS_STYLE: Record<DeviceStatus, { pill: string; dot: string; text: string }> = {
  online: {
    pill: "bg-status-ok/15 text-status-ok",
    dot: "bg-status-ok motion-safe:animate-pulse",
    text: "ONLINE",
  },
  stale: {
    pill: "bg-status-warn/15 text-status-warn",
    dot: "bg-status-warn",
    text: "STALE",
  },
  offline: {
    pill: "bg-status-alarm/15 text-status-alarm",
    dot: "bg-status-alarm",
    text: "OFFLINE",
  },
};

export function FleetPanel({
  devices,
  selectedDeviceId,
  onSelectDevice,
  alarmCountByDevice,
  nowMs,
}: FleetPanelProps) {
  if (devices.length === 0) {
    return (
      <section className="mb-6 rounded-lg border border-panel-border bg-panel-surface p-4 text-xs text-slate-400">
        Fleet telemetry: No ESP32 nodes registered yet. Connect via MQTT (<code className="text-slate-200">mine_sensor_mqtt.ino</code> + <code className="text-slate-200">npm run mqtt-bridge</code>), Wi-Fi HTTP (<code className="text-slate-200">mine_sensor.ino</code>), or USB (<code className="text-slate-200">npm run bridge</code>).
      </section>
    );
  }

  return (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Fleet Nodes & Link Telemetry ({devices.length})
        </h2>
        {devices.length > 1 && (
          <button
            type="button"
            aria-pressed={selectedDeviceId === null}
            onClick={() => onSelectDevice(null)}
            className={`min-h-[26px] rounded px-2.5 py-1 text-xs transition ${
              selectedDeviceId === null
                ? "bg-status-ok/20 text-status-ok"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            All Nodes
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {devices.map((d) => {
          const liveStatus = getDeviceLiveStatus(d, nowMs);
          const style = STATUS_STYLE[liveStatus];
          const isSelected = selectedDeviceId === d.deviceId;
          const devAlarmCount = alarmCountByDevice[d.deviceId] ?? 0;

          return (
            <button
              key={d.deviceId}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectDevice(isSelected ? null : d.deviceId)}
              className={`w-full rounded-lg border p-4 text-left transition ${
                isSelected
                  ? "border-status-ok/60 bg-panel-surface ring-1 ring-status-ok/30"
                  : devAlarmCount > 0
                  ? "border-status-alarm/50 bg-panel-surface hover:border-status-alarm/70"
                  : "border-panel-border bg-panel-surface hover:border-slate-600"
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-100">
                    {d.deviceId}
                  </span>
                  {d.label && <span className="text-xs text-slate-500">({d.label})</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  {devAlarmCount > 0 && (
                    <span className="rounded-full bg-status-alarm/15 px-2 py-0.5 text-[11px] font-medium text-status-alarm tabular-nums">
                      {devAlarmCount} {devAlarmCount === 1 ? "ALARM" : "ALARMS"}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${style.pill}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                    {style.text}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-400 tabular-nums sm:grid-cols-4">
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Wi-Fi RTT</span>
                  <span className="font-mono text-slate-200">
                    {d.lastRttMs !== null ? `${d.lastRttMs.toFixed(0)} ms` : "USB"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Ingest</span>
                  <span className="font-mono text-slate-200">
                    {d.ingestMs !== null ? `${d.ingestMs.toFixed(2)} ms` : "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Sample Age</span>
                  <span className="font-mono text-slate-200">
                    {d.sampleAgeMs !== null ? `${d.sampleAgeMs.toFixed(0)} ms` : "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-slate-500">Last Seen</span>
                  <span className="font-mono text-slate-200">{formatAge(d.lastSeen, nowMs)}</span>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-panel-border/70 pt-2 text-[11px] text-slate-400 tabular-nums">
                <span>Signal: {rssiLabel(d.rssiDbm)}</span>
                <span>
                  Power:{" "}
                  {d.batteryPct !== null
                    ? `${d.batteryPct.toFixed(0)}%${d.batteryV !== null ? ` (${d.batteryV.toFixed(2)}V)` : ""}`
                    : d.powerMode === "deep_sleep"
                    ? "Deep Sleep"
                    : d.powerMode === "usb"
                    ? "USB 5V"
                    : "Mains / USB"}
                </span>
                <span>Uptime: {formatUptime(d.uptimeS)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
