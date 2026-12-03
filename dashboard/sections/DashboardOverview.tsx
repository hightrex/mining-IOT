"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  CORE_SENSOR_TYPES,
  getDefaultThresholds,
  type AlarmAckMap,
  type AuditEvent,
  type DeviceTelemetry,
  type DeviceThresholdOverrides,
  type HistoryWindow,
  type SensorReading,
  type SensorType,
  type StreamPacket,
  type ThresholdConfig,
} from "@/types/sensor";
import { getDeviceLiveStatus } from "@/lib/dashboardMetrics";
import { SensorCard } from "@/components/SensorCard";
import { ReadingChart } from "@/components/ReadingChart";
import { StatusHeader, type StreamState } from "@/components/StatusHeader";
import { AlertBanner } from "@/components/AlertBanner";
import { FleetPanel } from "@/components/FleetPanel";
import { OperationsPanel } from "@/components/OperationsPanel";

const DEFAULT_THRESHOLDS = getDefaultThresholds();
const SOUND_PREF_KEY = "mine_alarm_sound";

const HISTORY_WINDOWS: Array<{ key: HistoryWindow; label: string; ms?: number }> = [
  { key: "live", label: "Live (60 pts)" },
  { key: "15m", label: "15m", ms: 15 * 60 * 1000 },
  { key: "1h", label: "1h", ms: 60 * 60 * 1000 },
  { key: "6h", label: "6h", ms: 6 * 60 * 60 * 1000 },
  { key: "24h", label: "24h", ms: 24 * 60 * 60 * 1000 },
  { key: "7d", label: "7d", ms: 7 * 24 * 60 * 60 * 1000 },
];

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function playDualToneChime(ctx: AudioContext): void {
  try {
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const tones: Array<{ freq: number; start: number; dur: number }> = [
      { freq: 880, start: now, dur: 0.11 },
      { freq: 660, start: now + 0.13, dur: 0.14 },
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(t.freq, t.start);
      gain.gain.setValueAtTime(0.001, t.start);
      gain.gain.exponentialRampToValueAtTime(0.08, t.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t.start + t.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t.start);
      osc.stop(t.start + t.dur + 0.01);
    }
  } catch {
    // Ignore browser autoplay / audio failures gracefully.
  }
}

export function DashboardOverview() {
  const router = useRouter();
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [historyWindow, setHistoryWindow] = useState<HistoryWindow>("live");
  const [devices, setDevices] = useState<DeviceTelemetry[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [thresholds, setThresholds] = useState<ThresholdConfig>(DEFAULT_THRESHOLDS);
  const [deviceOverrides, setDeviceOverrides] = useState<DeviceThresholdOverrides>({});
  const [acks, setAcks] = useState<AlarmAckMap>({});
  const [alarmStarts, setAlarmStarts] = useState<Record<string, string>>({});
  const [latest, setLatest] = useState<Record<string, SensorReading>>({});
  const [history, setHistory] = useState<Record<SensorType, SensorReading[]>>({});
  const [recentReadings, setRecentReadings] = useState<SensorReading[]>([]);
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const [acknowledging, setAcknowledging] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const activeLoadControllerRef = useRef<AbortController | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const seenUnackKeysRef = useRef<Set<string> | null>(null);
  const hasHydratedAlarmsRef = useRef(false);

  useEffect(() => {
    try {
      setSoundEnabled(window.localStorage.getItem(SOUND_PREF_KEY) === "1");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const loadData = useCallback(
    async (deviceFilter: string | null, win: HistoryWindow, signal?: AbortSignal) => {
      const query = deviceFilter ? `?deviceId=${encodeURIComponent(deviceFilter)}` : "";
      const ampFilter = deviceFilter ? `&deviceId=${encodeURIComponent(deviceFilter)}` : "";
      const winParam = win !== "live" ? `&window=${win}` : "";

      try {
        const [latestRes, fleetRes, recentRes, histRes] = await Promise.all([
          fetch(`/api/readings${query}`, { signal }),
          fetch(`/api/devices${query}`, { signal }),
          fetch(`/api/readings?recent=50&limit=50${ampFilter}`, { signal }),
          fetch(`/api/readings?allHistory=1&limit=60${ampFilter}${winParam}`, { signal }),
        ]);

        if (
          latestRes.status === 401 ||
          fleetRes.status === 401 ||
          recentRes.status === 401 ||
          histRes.status === 401
        ) {
          router.replace("/login");
          return;
        }

        if (latestRes.ok) {
          const { latest: latestList } = await latestRes.json();
          const byKey: Record<string, SensorReading> = {};
          for (const r of latestList as SensorReading[]) {
            byKey[`${r.deviceId}:${r.sensorType}`] = r;
          }
          setLatest(byKey);
        }

        if (fleetRes.ok) {
          const data = await fleetRes.json();
          setDevices(data.devices ?? []);
          setEvents(data.events ?? []);
          if (data.thresholds) setThresholds(data.thresholds);
          if (data.deviceOverrides) setDeviceOverrides(data.deviceOverrides);
          if (data.acks) setAcks(data.acks);
          if (data.alarmStarts) setAlarmStarts(data.alarmStarts);
        }

        if (recentRes.ok) {
          const { recent } = await recentRes.json();
          setRecentReadings(recent ?? []);
        }

        if (histRes.ok) {
          const { histories } = await histRes.json();
          setHistory(histories ?? {});
        }

        hasHydratedAlarmsRef.current = true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        throw err;
      }
    },
    [router]
  );

  useEffect(() => {
    activeLoadControllerRef.current?.abort();
    const controller = new AbortController();
    activeLoadControllerRef.current = controller;
    void loadData(selectedDeviceId, historyWindow, controller.signal);
    return () => controller.abort();
  }, [selectedDeviceId, historyWindow, loadData]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let unmounted = false;
    let wasDisconnected = false;
    const source = new EventSource("/api/readings/stream");

    source.onopen = () => {
      setStreamState("live");
      if (wasDisconnected) {
        wasDisconnected = false;
        activeLoadControllerRef.current?.abort();
        const controller = new AbortController();
        activeLoadControllerRef.current = controller;
        void loadData(selectedDeviceId, historyWindow, controller.signal);
      }
    };

    source.onmessage = (event) => {
      try {
        const packet: StreamPacket = JSON.parse(event.data);

        if (packet.type === "thresholds") {
          setThresholds(packet.thresholds);
          if (packet.deviceOverrides) {
            setDeviceOverrides(packet.deviceOverrides);
          }
          return;
        }

        if (packet.type === "ack") {
          setAcks(packet.acks);
          return;
        }

        if (packet.type === "event") {
          setEvents((prev) => [packet.event, ...prev].slice(0, 50));
          return;
        }

        if (packet.type === "telemetry") {
          setDevices((prev) => {
            const idx = prev.findIndex((d) => d.deviceId === packet.device.deviceId);
            if (idx === -1) return [packet.device, ...prev];
            const copy = [...prev];
            copy[idx] = packet.device;
            return copy;
          });

          if (packet.events.length > 0) {
            setEvents((prev) => [...packet.events.reverse(), ...prev].slice(0, 50));
            const triggered = packet.events.filter(
              (ev) => ev.eventType === "alarm_triggered" && ev.sensorType
            );
            if (triggered.length > 0) {
              setAlarmStarts((prev) => {
                const copy = { ...prev };
                for (const ev of triggered) {
                  copy[`${ev.deviceId}:${ev.sensorType}`] = ev.timestamp;
                }
                return copy;
              });
            }
          }

          if (selectedDeviceId && packet.device.deviceId !== selectedDeviceId) {
            return;
          }

          setLatest((prev) => {
            const copy = { ...prev };
            for (const r of packet.readings) {
              copy[`${r.deviceId}:${r.sensorType}`] = r;
            }
            return copy;
          });

          setHistory((prev) => {
            const copy = { ...prev };
            const winMs = HISTORY_WINDOWS.find((w) => w.key === historyWindow)?.ms;
            const cutoffMs = winMs ? Date.now() - winMs : null;

            for (const r of packet.readings) {
              const existing = copy[r.sensorType] ?? [];
              if (!existing.some((item) => item.id === r.id)) {
                const sameDevice = existing.filter((item) => item.deviceId === r.deviceId);
                const otherDevices = existing.filter((item) => item.deviceId !== r.deviceId);
                let nextSame = [...sameDevice, r];
                if (cutoffMs !== null) {
                  nextSame = nextSame
                    .filter((item) => Date.parse(item.timestamp) >= cutoffMs)
                    .slice(-240);
                } else {
                  nextSame = nextSame.slice(-60);
                }
                copy[r.sensorType] = [...otherDevices, ...nextSame].sort((a, b) => a.id - b.id);
              }
            }
            return copy;
          });

          setRecentReadings((prev) =>
            [...packet.readings.slice().reverse(), ...prev].slice(0, 50)
          );
        }
      } catch {
        // Ignore malformed SSE frames
      }
    };

    source.onerror = () => {
      wasDisconnected = true;
      setStreamState("reconnecting");
      void fetch("/api/devices")
        .then((res) => {
          if (!unmounted && res.status === 401) {
            source.close();
            router.replace("/login");
          }
        })
        .catch(() => {
          // Network offline — EventSource will continue reconnecting
        });
    };

    return () => {
      unmounted = true;
      source.close();
    };
  }, [selectedDeviceId, historyWindow, loadData, router]);

  async function handleAcknowledge() {
    setAcknowledging(true);
    try {
      const res = await fetch("/api/events/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: selectedDeviceId ?? "all" }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data.acks) setAcks(data.acks);
      }
    } finally {
      setAcknowledging(false);
    }
  }

  async function handleSaveThresholds(
    scope: string,
    next: ThresholdConfig,
    clearOverride = false
  ): Promise<{ ok: boolean; mqttPublished?: boolean; error?: string }> {
    try {
      const res = await fetch("/api/settings/thresholds", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          clearOverride,
          thresholds: clearOverride ? undefined : next,
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return { ok: false, error: "Session expired — please sign in again." };
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: errBody?.error ?? `HTTP ${res.status}` };
      }
      const data = await res.json();
      if (data.globalThresholds) setThresholds(data.globalThresholds);
      if (data.deviceOverrides) setDeviceOverrides(data.deviceOverrides);
      return { ok: true, mqttPublished: Boolean(data.mqttPublished) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "network error",
      };
    }
  }

  const latestValues = useMemo(() => Object.values(latest), [latest]);

  const latestBySensor = useMemo(() => {
    const byType: Partial<Record<SensorType, SensorReading>> = {};
    for (const r of latestValues) {
      const existing = byType[r.sensorType];
      if (!existing) {
        byType[r.sensorType] = r;
        continue;
      }
      if (r.alarm !== existing.alarm) {
        if (r.alarm) byType[r.sensorType] = r;
        continue;
      }
      const rTs = Date.parse(r.timestamp);
      const exTs = Date.parse(existing.timestamp);
      if (rTs > exTs || (rTs === exTs && r.id > existing.id)) {
        byType[r.sensorType] = r;
      }
    }
    return byType;
  }, [latestValues]);

  const { nodeCountBySensor, alarmNodeCountBySensor, alarmCountByDevice } = useMemo(() => {
    const nodesPerSensor: Record<string, Set<string>> = {};
    const alarmsPerSensor: Record<string, Set<string>> = {};
    const perDeviceAlarms: Record<string, number> = {};

    for (const r of latestValues) {
      if (!nodesPerSensor[r.sensorType]) nodesPerSensor[r.sensorType] = new Set();
      nodesPerSensor[r.sensorType]!.add(r.deviceId);
      if (r.alarm) {
        if (!alarmsPerSensor[r.sensorType]) alarmsPerSensor[r.sensorType] = new Set();
        alarmsPerSensor[r.sensorType]!.add(r.deviceId);
        perDeviceAlarms[r.deviceId] = (perDeviceAlarms[r.deviceId] ?? 0) + 1;
      }
    }

    const nodeCounts: Record<string, number> = {};
    const alarmNodeCounts: Record<string, number> = {};
    for (const [k, s] of Object.entries(nodesPerSensor)) nodeCounts[k] = s.size;
    for (const [k, s] of Object.entries(alarmsPerSensor)) alarmNodeCounts[k] = s.size;

    return {
      nodeCountBySensor: nodeCounts,
      alarmNodeCountBySensor: alarmNodeCounts,
      alarmCountByDevice: perDeviceAlarms,
    };
  }, [latestValues]);

  const visibleSensorTypes = useMemo(() => {
    const seen = new Set<string>([
      ...latestValues.map((r) => r.sensorType),
      ...Object.keys(history).filter((k) => (history[k]?.length ?? 0) > 0),
    ]);

    if (selectedDeviceId !== null && seen.size > 0) {
      const ordered = CORE_SENSOR_TYPES.filter((t) => seen.has(t));
      const extras = Array.from(seen)
        .filter((t) => !CORE_SENSOR_TYPES.includes(t))
        .sort();
      return [...ordered, ...extras];
    }

    const extras = Array.from(seen)
      .filter((t) => !CORE_SENSOR_TYPES.includes(t))
      .sort();
    return [...CORE_SENSOR_TYPES, ...extras];
  }, [latestValues, history, selectedDeviceId]);

  const activeAlarms = latestValues.filter((r) => r.alarm);
  const { unacknowledgedAlarms, acknowledgedAlarms } = useMemo(() => {
    const unacked: SensorReading[] = [];
    const acked: SensorReading[] = [];
    for (const r of activeAlarms) {
      const triggeredIso = alarmStarts[`${r.deviceId}:${r.sensorType}`] ?? r.timestamp;
      const devAckMs = acks[r.deviceId] ? Date.parse(acks[r.deviceId]!) : 0;
      const allAckMs = acks.all ? Date.parse(acks.all) : 0;
      const ackMs = Math.max(devAckMs, allAckMs);
      if (ackMs > 0 && ackMs >= Date.parse(triggeredIso)) {
        acked.push(r);
      } else {
        unacked.push(r);
      }
    }
    return { unacknowledgedAlarms: unacked, acknowledgedAlarms: acked };
  }, [activeAlarms, acks, alarmStarts]);

  useEffect(() => {
    const currentKeys = new Set(
      unacknowledgedAlarms.map(
        (r) => `${r.deviceId}:${r.sensorType}:${alarmStarts[`${r.deviceId}:${r.sensorType}`] ?? r.timestamp}`
      )
    );

    if (!hasHydratedAlarmsRef.current) {
      seenUnackKeysRef.current = currentKeys;
      return;
    }

    if (seenUnackKeysRef.current === null) {
      seenUnackKeysRef.current = currentKeys;
      return;
    }

    const hasNewAlarm = Array.from(currentKeys).some(
      (k) => !seenUnackKeysRef.current!.has(k)
    );
    seenUnackKeysRef.current = currentKeys;

    if (hasNewAlarm && soundEnabled) {
      const Ctor = getAudioContextCtor();
      if (Ctor) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new Ctor();
        }
        playDualToneChime(audioCtxRef.current);
      }
    }
  }, [unacknowledgedAlarms, alarmStarts, soundEnabled]);

  function handleToggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage access errors
    }
    if (next) {
      const Ctor = getAudioContextCtor();
      if (Ctor) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new Ctor();
        }
        if (audioCtxRef.current.state === "suspended") {
          void audioCtxRef.current.resume();
        }
      }
    }
  }

  const { onlineCount, staleCount, offlineCount, offlineDevices } = useMemo(() => {
    let online = 0;
    let stale = 0;
    let offline = 0;
    const offlineList: DeviceTelemetry[] = [];

    for (const d of devices) {
      const st = getDeviceLiveStatus(d, nowMs);
      if (st === "online") online += 1;
      else if (st === "stale") stale += 1;
      else {
        offline += 1;
        offlineList.push(d);
      }
    }
    return {
      onlineCount: online,
      staleCount: stale,
      offlineCount: offline,
      offlineDevices: offlineList,
    };
  }, [devices, nowMs]);

  const lowBatteryDevices = devices.filter(
    (d) => d.batteryPct !== null && d.batteryPct < 20
  );
  const effectiveThresholds = useMemo(() => {
    if (selectedDeviceId && deviceOverrides[selectedDeviceId]) {
      return { ...thresholds, ...deviceOverrides[selectedDeviceId] };
    }
    return thresholds;
  }, [thresholds, deviceOverrides, selectedDeviceId]);

  const activeDevices = Array.from(new Set(latestValues.map((r) => r.deviceId)));
  const lastUpdated = latestValues
    .map((r) => r.timestamp)
    .sort()
    .at(-1);

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-6 py-8">
      <StatusHeader
        anyAlarm={activeAlarms.length > 0}
        streamState={streamState}
        activeDevices={activeDevices}
        lastUpdated={lastUpdated}
        onlineCount={onlineCount}
        staleCount={staleCount}
        offlineCount={offlineCount}
        activeAlarmCount={activeAlarms.length}
        unackAlarmCount={unacknowledgedAlarms.length}
        selectedDeviceId={selectedDeviceId}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
      />

      <AlertBanner
        unacknowledgedAlarms={unacknowledgedAlarms}
        acknowledgedAlarms={acknowledgedAlarms}
        offlineDevices={offlineDevices}
        lowBatteryDevices={lowBatteryDevices}
        thresholds={thresholds}
        deviceOverrides={deviceOverrides}
        nowMs={nowMs}
        onAcknowledge={handleAcknowledge}
        acknowledging={acknowledging}
      />

      <FleetPanel
        devices={devices}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={setSelectedDeviceId}
        alarmCountByDevice={alarmCountByDevice}
        nowMs={nowMs}
      />

      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Live Sensor Telemetry
          {selectedDeviceId ? ` — ${selectedDeviceId}` : ""}
        </h2>
      </div>

      <section className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visibleSensorTypes.map((type) => {
          const reading = latestBySensor[type];
          const devRule = reading ? deviceOverrides[reading.deviceId]?.[type] : undefined;
          const thresholdRule = devRule ?? effectiveThresholds[type];
          return (
            <SensorCard
              key={type}
              sensorType={type}
              reading={reading}
              history={history[type] ?? []}
              thresholdRule={thresholdRule}
              isDeviceOverride={Boolean(devRule)}
              nodeCount={nodeCountBySensor[type] ?? 0}
              alarmNodeCount={alarmNodeCountBySensor[type] ?? 0}
              nowMs={nowMs}
            />
          );
        })}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Historical Telemetry Trends
        </h2>
        <div className="flex flex-wrap items-center gap-1">
          {HISTORY_WINDOWS.map((w) => (
            <button
              key={w.key}
              type="button"
              aria-pressed={historyWindow === w.key}
              onClick={() => setHistoryWindow(w.key)}
              className={`min-h-[28px] rounded border px-2.5 py-1 text-[11px] font-medium transition ${
                historyWindow === w.key
                  ? "border-status-ok/50 bg-status-ok/15 text-status-ok"
                  : "border-panel-border text-slate-400 hover:text-slate-200"
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {visibleSensorTypes.map((type) => (
          <ReadingChart
            key={type}
            sensorType={type}
            history={history[type] ?? []}
            thresholds={effectiveThresholds}
          />
        ))}
      </section>

      <OperationsPanel
        events={events}
        recentReadings={recentReadings}
        sensorTypes={visibleSensorTypes}
        latestBySensor={latestBySensor}
        devices={devices}
        thresholds={thresholds}
        deviceOverrides={deviceOverrides}
        selectedDeviceId={selectedDeviceId}
        historyWindow={historyWindow}
        onSaveThresholds={handleSaveThresholds}
      />
    </main>
  );
}
