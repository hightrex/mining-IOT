import test from "node:test";
import assert from "node:assert/strict";
import { parseSerialLine } from "../scripts/serial-bridge";

test("parseSerialLine parses JSON lines including expansion sensors", () => {
  const line = JSON.stringify({
    device_id: "esp32-shaft-02",
    label: "Ventilation Shaft",
    uptime_s: 120,
    readings: [
      { sensor_type: "pressure", value: 1009.4, unit: "hPa" },
      { sensor_type: "bad-slug!", value: 1, unit: "x" },
    ],
  });

  const parsed = parseSerialLine(line, "fallback-id", 12.5);
  assert.ok(parsed);
  assert.equal(parsed.device_id, "esp32-shaft-02");
  assert.equal(parsed.label, "Ventilation Shaft");
  assert.equal(parsed.power_mode, "usb");
  assert.equal(parsed.last_rtt_ms, 12.5);
  assert.equal(parsed.readings?.length, 1);
  assert.deepEqual(parsed.readings?.[0], {
    sensor_type: "pressure",
    value: 1009.4,
    raw_value: undefined,
    unit: "hPa",
    alarm: undefined,
    recorded_at: undefined,
  });
});

test("parseSerialLine parses Phase 1 bench text output", () => {
  const parsed = parseSerialLine(
    "T:31.2C H:64% | VIB:YES | Water raw: 1400",
    "esp32-bench-01",
    4.2
  );
  assert.ok(parsed);
  assert.equal(parsed.device_id, "esp32-bench-01");
  assert.equal(parsed.readings?.length, 4);
  assert.deepEqual(
    parsed.readings?.map((r) => [r.sensor_type, r.value, r.unit]),
    [
      ["temperature", 31.2, "C"],
      ["humidity", 64, "%"],
      ["vibration", 1, "bool"],
      ["water_level", 50, "%"],
    ]
  );
  assert.equal(parsed.readings?.[3]?.raw_value, 1400);
});

test("parseSerialLine ignores non-telemetry noise and empty lines", () => {
  assert.equal(parseSerialLine(""), null);
  assert.equal(parseSerialLine("WiFi connecting..."), null);
  assert.equal(parseSerialLine("{bad json"), null);
});
