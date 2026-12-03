"use client";

import { useRouter } from "next/navigation";

export type StreamState = "connecting" | "live" | "reconnecting";

interface StatusHeaderProps {
  anyAlarm: boolean;
  streamState: StreamState;
  activeDevices: string[];
  lastUpdated?: string;
  onlineCount: number;
  staleCount: number;
  offlineCount: number;
  activeAlarmCount: number;
  unackAlarmCount: number;
  selectedDeviceId: string | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

const STREAM_BADGE: Record<StreamState, { label: string; dotClass: string; textClass: string }> = {
  live: {
    label: "LIVE STREAM",
    dotClass: "bg-status-ok motion-safe:animate-pulse",
    textClass: "text-status-ok",
  },
  connecting: {
    label: "CONNECTING",
    dotClass: "bg-status-warn",
    textClass: "text-status-warn",
  },
  reconnecting: {
    label: "RECONNECTING",
    dotClass: "bg-status-warn motion-safe:animate-pulse",
    textClass: "text-status-warn",
  },
};

export function StatusHeader({
  anyAlarm,
  streamState,
  activeDevices,
  lastUpdated,
  onlineCount,
  staleCount,
  offlineCount,
  activeAlarmCount,
  unackAlarmCount,
  selectedDeviceId,
  soundEnabled,
  onToggleSound,
}: StatusHeaderProps) {
  const router = useRouter();
  const badge = STREAM_BADGE[streamState];

  async function handleLogout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="mb-6 border-b border-panel-border pb-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-100">
            Mine Site Sensor Monitor
          </h1>
          <p className="text-xs text-slate-500 tabular-nums">
            {activeDevices.length > 0
              ? `Active node${activeDevices.length > 1 ? "s" : ""}: ${activeDevices.join(", ")}`
              : "Waiting for live telemetry from ESP32"}
            {lastUpdated ? ` · Last reading ${new Date(lastUpdated).toLocaleTimeString()}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border border-panel-border bg-panel-surface px-2.5 py-1 text-xs font-medium ${badge.textClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
            {badge.label}
          </span>

          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              anyAlarm ? "bg-status-alarm/15 text-status-alarm" : "bg-status-ok/15 text-status-ok"
            }`}
          >
            {anyAlarm ? "SITE STATUS: ALARM" : "SITE STATUS: NORMAL"}
          </span>

          <button
            type="button"
            onClick={onToggleSound}
            title="Play an audible chime when a new threshold alarm triggers"
            className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition ${
              soundEnabled
                ? "border-status-ok/50 bg-status-ok/15 text-status-ok"
                : "border-panel-border bg-panel-surface text-slate-400 hover:border-slate-500 hover:text-slate-200"
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="h-3.5 w-3.5"
            >
              <path d="M2.5 6.2h2.6L8.5 3.4v9.2L5.1 9.8H2.5V6.2Z" />
              {soundEnabled ? (
                <>
                  <path d="M11 5.3a3.6 3.6 0 0 1 0 5.4" strokeLinecap="round" />
                  <path d="M12.9 3.6a6 6 0 0 1 0 8.8" strokeLinecap="round" />
                </>
              ) : (
                <path d="M11 5.5 14 10.5M14 5.5 11 10.5" strokeLinecap="round" />
              )}
            </svg>
            {soundEnabled ? "Sound: On" : "Sound: Off"}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[28px] rounded px-2 py-1 text-xs text-slate-400 underline decoration-dotted hover:text-slate-200"
          >
            Sign out
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-md border border-panel-border/80 bg-panel-surface/80 px-3 py-2">
          <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
            Fleet Health
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
            <span className="font-mono font-semibold text-status-ok">{onlineCount} online</span>
            {staleCount > 0 && (
              <span className="rounded bg-status-warn/15 px-1.5 py-0.5 font-mono text-[10px] text-status-warn">
                {staleCount} stale
              </span>
            )}
            {offlineCount > 0 && (
              <span className="rounded bg-status-alarm/15 px-1.5 py-0.5 font-mono text-[10px] text-status-alarm">
                {offlineCount} offline
              </span>
            )}
          </div>
        </div>

        <div className="rounded-md border border-panel-border/80 bg-panel-surface/80 px-3 py-2">
          <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
            Active Alarms
          </span>
          <div className="mt-0.5 flex items-baseline gap-2 text-xs tabular-nums">
            <span
              className={`font-mono font-semibold ${
                activeAlarmCount > 0 ? "text-status-alarm" : "text-slate-200"
              }`}
            >
              {activeAlarmCount}
            </span>
            <span className="text-[11px] text-slate-400">
              {activeAlarmCount === 0
                ? "All clear"
                : unackAlarmCount > 0
                ? `${unackAlarmCount} unacked`
                : "All acked"}
            </span>
          </div>
        </div>

        <div className="rounded-md border border-panel-border/80 bg-panel-surface/80 px-3 py-2">
          <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
            Active Scope
          </span>
          <span className="mt-0.5 block truncate font-mono text-xs font-semibold text-slate-200">
            {selectedDeviceId ?? "All Nodes"}
          </span>
        </div>

        <div className="rounded-md border border-panel-border/80 bg-panel-surface/80 px-3 py-2">
          <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
            Last Telemetry
          </span>
          <span
            aria-live="polite"
            className="mt-0.5 block font-mono text-xs font-semibold text-slate-200 tabular-nums"
          >
            {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "Waiting..."}
          </span>
        </div>
      </div>
    </header>
  );
}
