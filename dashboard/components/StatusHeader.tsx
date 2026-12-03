"use client";

import { useRouter } from "next/navigation";

export type StreamState = "connecting" | "live" | "reconnecting";

interface StatusHeaderProps {
  anyAlarm: boolean;
  streamState: StreamState;
  activeDevices: string[];
  lastUpdated?: string;
}

const STREAM_BADGE: Record<StreamState, { label: string; dotClass: string; textClass: string }> = {
  live: {
    label: "LIVE STREAM",
    dotClass: "bg-status-ok animate-pulse",
    textClass: "text-status-ok",
  },
  connecting: {
    label: "CONNECTING",
    dotClass: "bg-status-warn",
    textClass: "text-status-warn",
  },
  reconnecting: {
    label: "RECONNECTING",
    dotClass: "bg-status-warn animate-pulse",
    textClass: "text-status-warn",
  },
};

export function StatusHeader({
  anyAlarm,
  streamState,
  activeDevices,
  lastUpdated,
}: StatusHeaderProps) {
  const router = useRouter();
  const badge = STREAM_BADGE[streamState];

  async function handleLogout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-panel-border pb-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-100">
          Mine Site Sensor Monitor
        </h1>
        <p className="text-xs text-slate-500">
          {activeDevices.length > 0
            ? `Active node${activeDevices.length > 1 ? "s" : ""}: ${activeDevices.join(", ")}`
            : "Waiting for live telemetry from ESP32"}
          {lastUpdated ? ` · Last reading ${new Date(lastUpdated).toLocaleTimeString()}` : ""}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <span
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
          onClick={handleLogout}
          className="text-xs text-slate-400 underline decoration-dotted hover:text-slate-200"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}
