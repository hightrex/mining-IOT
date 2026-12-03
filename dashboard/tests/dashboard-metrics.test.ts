import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSparklineGeometry,
  computeNumericStats,
  getDeviceLiveStatus,
} from "../lib/dashboardMetrics";
import type { DeviceTelemetry, SensorReading } from "../types/sensor";

function makeDevice(
  overrides: Partial<Pick<DeviceTelemetry, "linkState" | "lastSeen" | "powerMode">>
): Pick<DeviceTelemetry, "linkState" | "lastSeen" | "powerMode"> {
  return {
    linkState: "online",
    lastSeen: new Date(1_700_000_000_000).toISOString(),
    powerMode: "usb",
    ...overrides,
  };
}

function makeReading(id: number, value: number, offsetMs: number): SensorReading {
  return {
    id,
    deviceId: "esp32-mine-01",
    sensorType: "temperature",
    value,
    rawValue: null,
    unit: "C",
    alarm: false,
    timestamp: new Date(1_700_000_000_000 + offsetMs).toISOString(),
  };
}

test("getDeviceLiveStatus respects normal, deep_sleep, and LWT offline thresholds", () => {
  const baseMs = 1_700_000_000_000;

  assert.equal(getDeviceLiveStatus(makeDevice({}), baseMs + 10_000), "online");
  assert.equal(getDeviceLiveStatus(makeDevice({}), baseMs + 25_000), "stale");
  assert.equal(getDeviceLiveStatus(makeDevice({}), baseMs + 65_000), "offline");

  assert.equal(
    getDeviceLiveStatus(makeDevice({ linkState: "offline" }), baseMs + 1_000),
    "offline"
  );

  assert.equal(
    getDeviceLiveStatus(makeDevice({ powerMode: "deep_sleep" }), baseMs + 90_000),
    "online"
  );
  assert.equal(
    getDeviceLiveStatus(makeDevice({ powerMode: "deep_sleep" }), baseMs + 180_000),
    "stale"
  );
  assert.equal(
    getDeviceLiveStatus(makeDevice({ powerMode: "deep_sleep" }), baseMs + 310_000),
    "offline"
  );
});

test("computeNumericStats handles empty, single-point, unsorted, and negative deltas", () => {
  assert.equal(computeNumericStats([]), null);

  const single = computeNumericStats([makeReading(1, 24.5, 0)]);
  assert.deepEqual(single, {
    count: 1,
    min: 24.5,
    avg: 24.5,
    max: 24.5,
    delta: null,
  });

  // Intentionally unsorted input array
  const stats = computeNumericStats([
    makeReading(3, 22.0, 20_000),
    makeReading(1, 26.0, 0),
    makeReading(2, 24.0, 10_000),
  ]);
  assert.ok(stats);
  assert.equal(stats.count, 3);
  assert.equal(stats.min, 22);
  assert.equal(stats.max, 26);
  assert.equal(stats.avg, 24);
  assert.equal(stats.delta, -2);
});

test("buildSparklineGeometry renders polyline, handles flat lines, and filters out-of-range thresholds", () => {
  assert.equal(buildSparklineGeometry([], 180, 38), null);
  assert.equal(buildSparklineGeometry([25], 180, 38), null);

  const flat = buildSparklineGeometry([10, 10, 10], 180, 38, 4, 45);
  assert.ok(flat);
  assert.equal(flat.lastPoint.y, 19);
  assert.equal(flat.thresholdY, null);

  const risingInRange = buildSparklineGeometry([20, 30, 50], 180, 38, 4, 35);
  assert.ok(risingInRange);
  assert.equal(risingInRange.lastPoint.x, 176);
  assert.equal(risingInRange.lastPoint.y, 4);
  assert.ok(risingInRange.thresholdY !== null);
  assert.ok(risingInRange.areaPath.startsWith("M 4 34 L 4 34"));
  assert.ok(risingInRange.areaPath.endsWith("L 176 34 Z"));

  const outOfRange = buildSparklineGeometry([20, 21, 22], 180, 38, 4, 80);
  assert.ok(outOfRange);
  assert.equal(outOfRange.thresholdY, null);
});
