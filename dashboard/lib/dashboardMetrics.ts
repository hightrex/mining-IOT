import type { DeviceStatus, DeviceTelemetry, SensorReading } from "@/types/sensor";

/**
 * Derives live connectivity status from device telemetry and the current wall clock.
 */
export function getDeviceLiveStatus(
  device: Pick<DeviceTelemetry, "linkState" | "lastSeen" | "powerMode">,
  nowMs: number
): DeviceStatus {
  if (device.linkState === "offline") return "offline";
  const lastSeenMs = Date.parse(device.lastSeen);
  const ageMs = Number.isFinite(lastSeenMs) ? Math.max(0, nowMs - lastSeenMs) : Number.POSITIVE_INFINITY;
  if (device.powerMode === "deep_sleep") {
    if (ageMs <= 120_000) return "online";
    if (ageMs <= 300_000) return "stale";
    return "offline";
  }
  if (ageMs <= 15_000) return "online";
  if (ageMs <= 60_000) return "stale";
  return "offline";
}

export interface NumericSeriesStats {
  count: number;
  min: number;
  avg: number;
  max: number;
  delta: number | null;
}

/**
 * Computes min, mean, max, and latest consecutive delta across chronologically ordered finite readings.
 */
export function computeNumericStats(readings: SensorReading[]): NumericSeriesStats | null {
  const finite = readings.filter((r) => Number.isFinite(r.value));
  if (finite.length === 0) return null;

  const sorted = [...finite].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id
  );

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;

  for (const r of sorted) {
    if (r.value < min) min = r.value;
    if (r.value > max) max = r.value;
    sum += r.value;
  }

  const last = sorted[sorted.length - 1]!;
  const prev = sorted.length >= 2 ? sorted[sorted.length - 2]! : null;
  const delta = prev !== null ? Number((last.value - prev.value).toFixed(2)) : null;

  return {
    count: sorted.length,
    min,
    avg: sum / sorted.length,
    max,
    delta,
  };
}

export interface SparklineGeometry {
  polylinePoints: string;
  areaPath: string;
  lastPoint: { x: number; y: number };
  thresholdY: number | null;
}

/**
 * Builds SVG polyline, shaded area path, endpoint dot, and optional in-range threshold line coordinates.
 */
export function buildSparklineGeometry(
  values: number[],
  width: number,
  height: number,
  padding = 4,
  thresholdValue: number | null = null
): SparklineGeometry | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return null;

  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;

  const mapY = (v: number): number => {
    if (span === 0) return height / 2;
    const ratio = (v - min) / span;
    return Number((height - padding - ratio * usableH).toFixed(2));
  };

  const coords = finite.map((v, idx) => {
    const x = Number((padding + (idx / (finite.length - 1)) * usableW).toFixed(2));
    const y = mapY(v);
    return { x, y };
  });

  const polylinePoints = coords.map((p) => `${p.x},${p.y}`).join(" ");
  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  const baselineY = Number((height - padding).toFixed(2));
  const areaPath = [
    `M ${first.x} ${baselineY}`,
    ...coords.map((p) => `L ${p.x} ${p.y}`),
    `L ${last.x} ${baselineY}`,
    "Z",
  ].join(" ");

  let thresholdY: number | null = null;
  if (thresholdValue !== null && Number.isFinite(thresholdValue) && span > 0) {
    const candidateY = mapY(thresholdValue);
    if (candidateY >= padding && candidateY <= height - padding) {
      thresholdY = candidateY;
    }
  }

  return {
    polylinePoints,
    areaPath,
    lastPoint: last,
    thresholdY,
  };
}
