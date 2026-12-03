"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import {
  CORE_SENSOR_TYPES,
  getDefaultThresholds,
  type AuditEvent,
  type DeviceTelemetry,
  type SensorReading,
  type SensorType,
  type StreamPacket,
  type ThresholdConfig,
} from "@/types/sensor";
import { SensorCard } from "@/components/SensorCard";
import { ReadingChart } from "@/components/ReadingChart";
import { StatusHeader, type StreamState } from "@/components/StatusHeader";
import { AlertBanner } from "@/components/AlertBanner";
import { FleetPanel } from "@/components/FleetPanel";
import { OperationsPanel } from "@/components/OperationsPanel";

const DEFAULT_THRESHOLDS = getDefaultThresholds();

export function DashboardOverview() {
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceTelemetry[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [thresholds, setThresholds] = useState<ThresholdConfig>(DEFAULT_THRESHOLDS);
  const [latest, setLatest] = useState<Partial<Record<SensorType, SensorReading>>>({});
  const [history, setHistory] = useState<Record<SensorType, SensorReading[]>>({});
  const [recentReadings, setRecentReadings] = useState<SensorReading[]>([]);
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const [acknowledging, setAcknowledging] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadData = useCallback(async (deviceFilter: string | null) => {
    const query = deviceFilter ? `?deviceId=${encodeURIComponent(deviceFilter)}` : "";
    const ampFilter = deviceFilter ? `&deviceId=${encodeURIComponent(deviceFilter)}` : "";

    const [latestRes, fleetRes, recentRes, histRes] = await Promise.all([
      fetch(`/api/readings${query}`),
      fetch(`/api/devices${query}`),
      fetch(`/api/readings?recent=50&limit=50${ampFilter}`),
      fetch(`/api/readings?allHistory=1&limit=60${ampFilter}`),
    ]);

    if (latestRes.ok) {
      const { latest: latestList } = await latestRes.json();
      const byType: Partial<Record<SensorType, SensorReading>> = {};
      for (const r of latestList as SensorReading[]) byType[r.sensorType] = r;
      setLatest(byType);
    }

    if (fleetRes.ok) {
      const data = await fleetRes.json();
      setDevices(data.devices ?? []);
      setEvents(data.events ?? []);
      if (data.thresholds) setThresholds(data.thresholds);
    }

    if (recentRes.ok) {
      const { recent } = await recentRes.json();
      setRecentReadings(recent ?? []);
    }

    if (histRes.ok) {
      const { histories } = await histRes.json();
      setHistory(histories ?? {});
    }
  }, []);

  useEffect(() => {
    void loadData(selectedDeviceId);
  }, [selectedDeviceId, loadData]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/readings/stream");

    source.onopen = () => {
      setStreamState("live");
    };

    source.onmessage = (event) => {
      try {
        const packet: StreamPacket = JSON.parse(event.data);

        if (packet.type === "thresholds") {
          setThresholds(packet.thresholds);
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
          }

          if (selectedDeviceId && packet.device.deviceId !== selectedDeviceId) {
            return;
          }

          setLatest((prev) => {
            const copy = { ...prev };
            for (const r of packet.readings) copy[r.sensorType] = r;
            return copy;
          });

          setHistory((prev) => {
            const copy = { ...prev };
            for (const r of packet.readings) {
              const existing = copy[r.sensorType] ?? [];
              if (!existing.some((item) => item.id === r.id)) {
                copy[r.sensorType] = [...existing, r].slice(-60);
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
      setStreamState("reconnecting");
    };

    return () => source.close();
  }, [selectedDeviceId]);

  async function handleAcknowledge() {
    setAcknowledging(true);
    try {
      await fetch("/api/events/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: selectedDeviceId ?? "all" }),
      });
    } finally {
      setAcknowledging(false);
    }
  }

  async function handleSaveThresholds(next: ThresholdConfig) {
    const res = await fetch("/api/settings/thresholds", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      const data = await res.json();
      setThresholds(data.thresholds);
    }
  }

  const visibleSensorTypes = useMemo(() => {
    const seen = new Set<string>([
      ...Object.keys(latest),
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
  }, [latest, history, selectedDeviceId]);

  const latestValues = Object.values(latest).filter(
    (r): r is SensorReading => Boolean(r)
  );
  const activeAlarms = latestValues.filter((r) => r.alarm);
  const offlineDevices = devices.filter((d) => {
    if (d.linkState === "offline") return true;
    const ageMs = Math.max(0, nowMs - Date.parse(d.lastSeen));
    const cutoff = d.powerMode === "deep_sleep" ? 300_000 : 60_000;
    return ageMs > cutoff;
  });
  const lowBatteryDevices = devices.filter(
    (d) => d.batteryPct !== null && d.batteryPct < 20
  );
  const activeDevices = Array.from(new Set(latestValues.map((r) => r.deviceId)));
  const lastUpdated = latestValues
    .map((r) => r.timestamp)
    .sort()
    .at(-1);

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <StatusHeader
        anyAlarm={activeAlarms.length > 0}
        streamState={streamState}
        activeDevices={activeDevices}
        lastUpdated={lastUpdated}
      />

      <AlertBanner
        activeAlarms={activeAlarms}
        offlineDevices={offlineDevices}
        lowBatteryDevices={lowBatteryDevices}
        thresholds={thresholds}
        onAcknowledge={handleAcknowledge}
        acknowledging={acknowledging}
      />

      <FleetPanel
        devices={devices}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={setSelectedDeviceId}
        nowMs={nowMs}
      />

      <section className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visibleSensorTypes.map((type) => (
          <SensorCard
            key={type}
            sensorType={type}
            reading={latest[type]}
            thresholdRule={thresholds[type]}
            nowMs={nowMs}
          />
        ))}
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {visibleSensorTypes.map((type) => (
          <ReadingChart
            key={type}
            sensorType={type}
            history={history[type] ?? []}
            thresholds={thresholds}
          />
        ))}
      </section>

      <OperationsPanel
        events={events}
        recentReadings={recentReadings}
        sensorTypes={visibleSensorTypes}
        latestBySensor={latest}
        thresholds={thresholds}
        selectedDeviceId={selectedDeviceId}
        onSaveThresholds={handleSaveThresholds}
      />
    </main>
  );
}
