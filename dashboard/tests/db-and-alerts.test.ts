import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  dispatchExternalAlerts,
  redactSecret,
  sanitizeAlertText,
} from "../lib/alerts";
import { csvCell } from "../lib/csv";
import { parseEnvContent } from "../lib/envFile";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from "../lib/rateLimit";
import { readJsonWithLimit } from "../lib/request";
import {
  getSensorMeta,
  getWarningThreshold,
  isPreAlarmWarning,
  isValidDeviceId,
  isValidSensorType,
  isValidUnit,
  normalizeThresholds,
} from "../types/sensor";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mine-sensor-test-"));
const tempDbPath = path.join(tempDir, "test-readings.db");
process.env.DATABASE_PATH = tempDbPath;

const authMod = require("../lib/auth") as typeof import("../lib/auth");
const dbMod = require("../lib/db") as typeof import("../lib/db");
const {
  CapacityError,
  acknowledgeAlarms,
  clearDeviceThresholds,
  evaluateAlarm,
  getAlarmAcks,
  getDeviceThresholdOverrides,
  getGlobalThresholds,
  getHistory,
  getLatestAlarmTriggerTimes,
  getLatestReadings,
  getThresholds,
  ingestBatch,
  markDeviceLinkState,
  pruneOldTelemetry,
  sweepOfflineDevices,
  updateThresholds,
} = dbMod;

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("sensor schema validation and threshold normalization", () => {
  assert.equal(isValidSensorType("temperature"), true);
  assert.equal(isValidSensorType("gas_ppm"), true);
  assert.equal(isValidSensorType("BadSlug"), false);
  assert.equal(isValidSensorType("a"), false);

  const legacy = normalizeThresholds({
    temperatureMax: 52,
    humidityMax: 78,
    waterLevelMax: 55,
    vibrationAlarm: false,
  });
  assert.deepEqual(legacy.temperature, { enabled: true, op: "gte", value: 52 });
  assert.deepEqual(legacy.vibration, { enabled: false, op: "eq", value: 1 });

  const thresholds = getThresholds();
  assert.equal(evaluateAlarm("temperature", 45, thresholds), true);
  assert.equal(evaluateAlarm("temperature", 44.9, thresholds), false);
});

test("ingestBatch balances per-device history and validates edge timestamps", () => {
  const validPastIso = new Date(Date.now() - 10_000).toISOString();
  const futureIso = new Date(Date.now() + 300_000).toISOString();

  for (let i = 1; i <= 3; i++) {
    ingestBatch({
      deviceId: "node-a",
      recordedAt: validPastIso,
      items: [{ sensorType: "temperature", value: 20 + i, unit: "C" }],
    });
    ingestBatch({
      deviceId: "node-b",
      recordedAt: futureIso, // too far ahead -> falls back to server time
      items: [{ sensorType: "temperature", value: 30 + i, unit: "C" }],
    });
  }

  const allNodesLimit2 = getHistory("temperature", 2);
  const nodeAPoints = allNodesLimit2.filter((r) => r.deviceId === "node-a");
  const nodeBPoints = allNodesLimit2.filter((r) => r.deviceId === "node-b");

  assert.equal(nodeAPoints.length, 2);
  assert.equal(nodeBPoints.length, 2);
  assert.deepEqual(
    nodeAPoints.map((r) => r.value),
    [22, 23]
  );
  assert.equal(nodeAPoints[0]?.timestamp, validPastIso);
  assert.notEqual(nodeBPoints[0]?.timestamp, futureIso);
});

test("alarm trigger, persistent acknowledgment, clear, and re-trigger lifecycle", async () => {
  updateThresholds({
    temperature: { enabled: true, op: "gte", value: 40 },
  });

  // 1. Trigger alarm
  const res1 = ingestBatch({
    deviceId: "node-ack",
    items: [{ sensorType: "temperature", value: 42, unit: "C" }],
  });
  assert.equal(res1.readings[0]?.alarm, true);
  assert.ok(res1.events.some((e) => e.eventType === "alarm_triggered"));

  const starts1 = getLatestAlarmTriggerTimes("node-ack");
  const firstTriggerIso = starts1["node-ack:temperature"];
  assert.ok(firstTriggerIso);

  // 2. Operator acknowledges
  await new Promise((r) => setTimeout(r, 15));
  const { acks } = acknowledgeAlarms("node-ack");
  assert.ok(acks["node-ack"]);
  assert.ok(Date.parse(acks["node-ack"]!) >= Date.parse(firstTriggerIso));
  assert.equal(getAlarmAcks()["node-ack"], acks["node-ack"]);

  // 3. Continuous alarm stays acknowledged (no new alarm_triggered event)
  const res2 = ingestBatch({
    deviceId: "node-ack",
    items: [{ sensorType: "temperature", value: 43, unit: "C" }],
  });
  assert.equal(res2.readings[0]?.alarm, true);
  assert.equal(
    res2.events.some((e) => e.eventType === "alarm_triggered"),
    false
  );

  // 4. Clear alarm then re-trigger -> trigger timestamp advances past ack
  const res3 = ingestBatch({
    deviceId: "node-ack",
    items: [{ sensorType: "temperature", value: 30, unit: "C" }],
  });
  assert.ok(res3.events.some((e) => e.eventType === "alarm_cleared"));

  await new Promise((r) => setTimeout(r, 15));
  const res4 = ingestBatch({
    deviceId: "node-ack",
    items: [{ sensorType: "temperature", value: 44, unit: "C" }],
  });
  assert.ok(res4.events.some((e) => e.eventType === "alarm_triggered"));
  const secondTriggerIso = getLatestAlarmTriggerTimes("node-ack")["node-ack:temperature"]!;
  assert.ok(Date.parse(secondTriggerIso) > Date.parse(acks["node-ack"]!));
});

test("LWT link state and offline sweep handle mains vs deep_sleep cutoffs", () => {
  ingestBatch({
    deviceId: "node-mains",
    powerMode: "mains",
    items: [{ sensorType: "temperature", value: 25, unit: "C" }],
  });
  ingestBatch({
    deviceId: "node-sleep",
    powerMode: "deep_sleep",
    items: [{ sensorType: "temperature", value: 25, unit: "C" }],
  });

  // 90s later: mains (>60s) should go offline, deep_sleep (<300s) stays online
  const transitions90s = sweepOfflineDevices(Date.now() + 90_000);
  const offlineIds = transitions90s.map((t) => t.device.deviceId);
  assert.ok(offlineIds.includes("node-mains"));
  assert.ok(!offlineIds.includes("node-sleep"));

  // LWT recovery brings node-mains back online
  const lwtOn = markDeviceLinkState("node-mains", "online", "MQTT online");
  assert.equal(lwtOn.device?.status, "online");
  assert.equal(lwtOn.event?.eventType, "device_online");
});

test("hysteresis deadband and consecutive-sample debounce prevent flapping", () => {
  updateThresholds({
    temperature: {
      enabled: true,
      op: "gte",
      value: 45,
      hysteresis: 2,
      debounceCount: 3,
    },
  });

  // 1st and 2nd breaches do not alarm yet (debounce = 3)
  const r1 = ingestBatch({
    deviceId: "node-hyst",
    items: [{ sensorType: "temperature", value: 46, unit: "C" }],
  });
  assert.equal(r1.readings[0]?.alarm, false);

  const r2 = ingestBatch({
    deviceId: "node-hyst",
    items: [{ sensorType: "temperature", value: 46.5, unit: "C" }],
  });
  assert.equal(r2.readings[0]?.alarm, false);

  // 3rd consecutive breach triggers alarm
  const r3 = ingestBatch({
    deviceId: "node-hyst",
    items: [{ sensorType: "temperature", value: 45.2, unit: "C" }],
  });
  assert.equal(r3.readings[0]?.alarm, true);
  assert.ok(r3.events.some((e) => e.eventType === "alarm_triggered"));

  // Drops into deadband [43, 45) -> stays in alarm
  const r4 = ingestBatch({
    deviceId: "node-hyst",
    items: [{ sensorType: "temperature", value: 43.5, unit: "C" }],
  });
  assert.equal(r4.readings[0]?.alarm, true);
  assert.equal(
    r4.events.some((e) => e.eventType === "alarm_cleared"),
    false
  );

  // Drops below 45 - 2 = 43 -> clears
  const r5 = ingestBatch({
    deviceId: "node-hyst",
    items: [{ sensorType: "temperature", value: 42.9, unit: "C" }],
  });
  assert.equal(r5.readings[0]?.alarm, false);
  assert.ok(r5.events.some((e) => e.eventType === "alarm_cleared"));
});

test("per-device threshold overrides merge with global defaults and revert cleanly", () => {
  updateThresholds({
    temperature: { enabled: true, op: "gte", value: 45, hysteresis: 0, debounceCount: 1 },
  });

  updateThresholds(
    {
      temperature: { enabled: true, op: "gte", value: 60, hysteresis: 3, debounceCount: 1 },
    },
    "node-hot"
  );

  assert.equal(getGlobalThresholds().temperature?.value, 45);
  assert.equal(getThresholds("node-hot").temperature?.value, 60);
  assert.equal(getThresholds("node-other").temperature?.value, 45);
  assert.ok(getDeviceThresholdOverrides()["node-hot"]);

  // 52 C alarms on node-other (global 45) but not on node-hot (override 60)
  const hotRes = ingestBatch({
    deviceId: "node-hot",
    items: [{ sensorType: "temperature", value: 52, unit: "C" }],
  });
  const otherRes = ingestBatch({
    deviceId: "node-other",
    items: [{ sensorType: "temperature", value: 52, unit: "C" }],
  });
  assert.equal(hotRes.readings[0]?.alarm, false);
  assert.equal(otherRes.readings[0]?.alarm, true);

  clearDeviceThresholds("node-hot");
  assert.equal(getThresholds("node-hot").temperature?.value, 45);
  assert.equal(getDeviceThresholdOverrides()["node-hot"], undefined);
});

test("pre-alarm warning band calculates 85% gte and +5% lte thresholds", () => {
  const gteRule = { enabled: true, op: "gte" as const, value: 45 };
  assert.equal(getWarningThreshold(gteRule), 38.3);
  assert.equal(isPreAlarmWarning(38.2, gteRule, false), false);
  assert.equal(isPreAlarmWarning(39.0, gteRule, false), true);
  assert.equal(isPreAlarmWarning(46.0, gteRule, true), false);

  const lteRule = { enabled: true, op: "lte" as const, value: 100 };
  assert.equal(getWarningThreshold(lteRule), 105);
  assert.equal(isPreAlarmWarning(104, lteRule, false), true);
  assert.equal(isPreAlarmWarning(106, lteRule, false), false);
});

test("time-window history downsamples long runs while preserving alarms and prunes old rows", () => {
  updateThresholds({
    temperature: { enabled: true, op: "gte", value: 50, hysteresis: 0, debounceCount: 1 },
  });

  const nowMs = Date.now();
  // Insert 220 points within the last hour + 1 alarm spike + 1 very old point (45 days ago)
  const oldIso = new Date(nowMs - 45 * 24 * 60 * 60 * 1000).toISOString();
  ingestBatch({
    deviceId: "node-win",
    recordedAt: oldIso,
    items: [{ sensorType: "temperature", value: 21, unit: "C" }],
  });

  // Note: resolveReadingTimestamp rejects timestamps < 2024 or future, so 45d ago is preserved.
  for (let i = 0; i < 220; i++) {
    const ts = new Date(nowMs - (220 - i) * 10_000).toISOString();
    const val = i === 111 ? 55 : 25 + (i % 5);
    ingestBatch({
      deviceId: "node-win",
      recordedAt: ts,
      items: [{ sensorType: "temperature", value: val, unit: "C" }],
    });
  }

  const since1h = new Date(nowMs - 60 * 60 * 1000).toISOString();
  const windowed = getHistory("temperature", 60, "node-win", since1h);
  assert.ok(windowed.length <= 185);
  assert.ok(windowed.length >= 175);
  assert.ok(windowed.some((r) => r.value === 55 && r.alarm));

  const pruned = pruneOldTelemetry(30, 90, nowMs);
  assert.ok(pruned.deletedReadings >= 1);

  const allLeft = getHistory("temperature", 500, "node-win", new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString());
  assert.equal(allLeft.some((r) => r.timestamp === oldIso), false);
});

test("isValidDeviceId and isValidUnit reject reserved names, wildcards, and formula injections", () => {
  assert.equal(isValidDeviceId("esp32-mine-01"), true);
  assert.equal(isValidDeviceId("sim_node_2"), true);
  assert.equal(isValidDeviceId("global"), false);
  assert.equal(isValidDeviceId("ALL"), false);
  assert.equal(isValidDeviceId("system"), false);
  assert.equal(isValidDeviceId("time"), false);
  assert.equal(isValidDeviceId("__proto__"), false);
  assert.equal(isValidDeviceId("constructor"), false);
  assert.equal(isValidDeviceId("mine/+/config"), false);
  assert.equal(isValidDeviceId("node#1"), false);
  assert.equal(isValidDeviceId("=CMD()"), false);

  assert.equal(isValidUnit("C"), true);
  assert.equal(isValidUnit("%"), true);
  assert.equal(isValidUnit("hPa"), true);
  assert.equal(isValidUnit("°C"), true);
  assert.equal(isValidUnit("=1+1"), false);
  assert.equal(isValidUnit("+cmd"), false);
  assert.equal(isValidUnit("C\r\n"), false);
});

test("getLatestReadings returns per-device latest readings so one node never masks another's alarm", () => {
  updateThresholds({
    temperature: { enabled: true, op: "gte", value: 45, hysteresis: 0, debounceCount: 1 },
  });

  ingestBatch({
    deviceId: "fleet-alpha",
    items: [{ sensorType: "temperature", value: 52, unit: "C" }],
  });
  ingestBatch({
    deviceId: "fleet-beta",
    items: [{ sensorType: "temperature", value: 24, unit: "C" }],
  });

  const latestAll = getLatestReadings();
  const alphaTemp = latestAll.find(
    (r) => r.deviceId === "fleet-alpha" && r.sensorType === "temperature"
  );
  const betaTemp = latestAll.find(
    (r) => r.deviceId === "fleet-beta" && r.sensorType === "temperature"
  );

  assert.ok(alphaTemp);
  assert.ok(betaTemp);
  assert.equal(alphaTemp.alarm, true);
  assert.equal(betaTemp.alarm, false);
});

test("auth helpers fail closed, support revocable sessions, CSRF origin checks, and rate limiting", () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevKey = process.env.INGEST_API_KEY;
  process.env.SESSION_SECRET = "test-session-secret";

  try {
    delete process.env.INGEST_API_KEY;
    assert.equal(authMod.isValidApiKey(""), false);
    assert.equal(authMod.isValidApiKey("anything"), false);

    process.env.INGEST_API_KEY = "super-secret-ingest-key";
    assert.equal(authMod.isValidApiKey("super-secret-ingest-key"), true);
    assert.equal(authMod.isValidApiKey("super-secret-ingest-ke"), false);

    const token = authMod.createSessionToken("operator-1");
    assert.equal(authMod.verifySessionToken(token), true);
    assert.equal(authMod.verifySessionToken(`${token}.extra`), false);
    assert.equal(authMod.verifySessionToken("bad-token"), false);

    authMod.revokeSessionToken(token);
    assert.equal(authMod.verifySessionToken(token), false);

    assert.equal(authMod.constantTimeEqual("abc", "abc"), true);
    assert.equal(authMod.constantTimeEqual("abc", "abcd"), false);

    const sameOriginReq = new NextRequest("http://127.0.0.1:3000/api/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
      },
    });
    assert.equal(authMod.isSameOriginRequest(sameOriginReq), true);

    const crossOriginReq = new NextRequest("http://127.0.0.1:3000/api/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://evil.example:3000",
      },
    });
    assert.equal(authMod.isSameOriginRequest(crossOriginReq), false);

    const noOriginReq = new NextRequest("http://127.0.0.1:3000/api/login", {
      method: "POST",
      headers: { host: "127.0.0.1:3000" },
    });
    assert.equal(authMod.isSameOriginRequest(noOriginReq), false);

    const proxiedHttpsReq = new NextRequest("http://127.0.0.1:3000/api/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    assert.equal(authMod.isHttpsRequest(proxiedHttpsReq), true);

    const testIp = "198.51.100.77";
    clearLoginFailures(testIp);
    for (let i = 0; i < 10; i++) {
      assert.equal(checkLoginRateLimit(testIp).allowed, true);
      recordLoginFailure(testIp);
    }
    const blocked = checkLoginRateLimit(testIp);
    assert.equal(blocked.allowed, false);
    assert.ok((blocked.retryAfterSec ?? 0) > 0);
    clearLoginFailures(testIp);
    assert.equal(checkLoginRateLimit(testIp).allowed, true);
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevKey === undefined) delete process.env.INGEST_API_KEY;
    else process.env.INGEST_API_KEY = prevKey;
  }
});

test("partial global threshold updates preserve previously saved rules and env overrides", () => {
  const prevTempEnv = process.env.TEMP_ALARM_C;
  process.env.TEMP_ALARM_C = "51";
  try {
    dbMod.default.prepare("DELETE FROM settings WHERE key = 'thresholds'").run();

    // Env override applies when temperature hasn't been saved in DB
    assert.equal(getGlobalThresholds().temperature?.value, 51);

    // Partial update to water_level must NOT clobber TEMP_ALARM_C env override
    updateThresholds({
      water_level: { enabled: true, op: "gte", value: 65, hysteresis: 3, debounceCount: 2 },
    });
    assert.equal(getGlobalThresholds().temperature?.value, 51);
    assert.equal(getGlobalThresholds().water_level?.value, 65);

    // Subsequent partial update to humidity must preserve saved water_level (65)
    updateThresholds({
      humidity: { enabled: true, op: "gte", value: 92 },
    });
    const afterSecond = getGlobalThresholds();
    assert.equal(afterSecond.temperature?.value, 51);
    assert.equal(afterSecond.water_level?.value, 65);
    assert.equal(afterSecond.humidity?.value, 92);
  } finally {
    if (prevTempEnv === undefined) delete process.env.TEMP_ALARM_C;
    else process.env.TEMP_ALARM_C = prevTempEnv;
  }
});

test("getHistory spans full 7d window above 5000 rows and bounds sustained alarm plateaus", () => {
  updateThresholds({
    temperature: { enabled: true, op: "gte", value: 40, hysteresis: 0, debounceCount: 1 },
  });

  const nowMs = Date.now();
  const deviceId = "node-7d-span";
  const stmt = dbMod.default.prepare(
    `INSERT INTO readings (device_id, sensor_type, value, raw_value, unit, alarm, sample_age_ms, timestamp)
     VALUES (?, 'temperature', ?, NULL, 'C', ?, 10, ?)`
  );

  // Insert 5500 rows spanning 7 days (all in alarm state to also test plateau bounding)
  const startMs = nowMs - 6.5 * 24 * 60 * 60 * 1000;
  const stepMs = (6.5 * 24 * 60 * 60 * 1000) / 5500;
  const insertMany = dbMod.default.transaction(() => {
    for (let i = 0; i < 5500; i++) {
      const ts = new Date(startMs + i * stepMs).toISOString();
      stmt.run(deviceId, 45 + (i % 5), 1, ts);
    }
  });
  insertMany();

  const since7d = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
  const hist = getHistory("temperature", 60, deviceId, since7d);
  assert.ok(hist.length > 100 && hist.length <= 400);
  const newestHistMs = Date.parse(hist[hist.length - 1]!.timestamp);
  // Must include points near `nowMs`, not chopped at ~6.9h after startMs
  assert.ok(nowMs - newestHistMs < 2 * 60 * 60 * 1000);
});

test("csvCell neutralizes formula and CR row injections", () => {
  assert.equal(csvCell("=CMD()"), "'=CMD()");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\tcmd"), "'\tcmd");
  assert.equal(csvCell("safe\rforged,row"), "\"safe\rforged,row\"");
  assert.equal(csvCell("esp32-mine-01"), "esp32-mine-01");
});

test("out-of-order historical reading does not overwrite newer getLatestReadings", () => {
  const nowMs = Date.now();
  const liveIso = new Date(nowMs - 5_000).toISOString();
  const staleIso = new Date(nowMs - 120_000).toISOString();

  ingestBatch({
    deviceId: "node-chrono",
    recordedAt: liveIso,
    items: [{ sensorType: "temperature", value: 31.5, unit: "C" }],
  });
  ingestBatch({
    deviceId: "node-chrono",
    recordedAt: staleIso,
    items: [{ sensorType: "temperature", value: 19.0, unit: "C" }],
  });

  const latest = getLatestReadings("node-chrono").find(
    (r) => r.sensorType === "temperature"
  );
  assert.ok(latest);
  assert.equal(latest.value, 31.5);
  assert.equal(latest.timestamp, liveIso);
});

test("parseEnvContent handles quotes, inline comments, export prefix, and digit keys", () => {
  const parsed = parseEnvContent(`
    # comment
    export API_V2_KEY="secret#123"
    SINGLE='hello world'
    UNQUOTED=abc123 # trailing comment
    SPACES = "padded"
  `);
  assert.equal(parsed.API_V2_KEY, "secret#123");
  assert.equal(parsed.SINGLE, "hello world");
  assert.equal(parsed.UNQUOTED, "abc123");
  assert.equal(parsed.SPACES, "padded");
});

test("getWarningThreshold handles pressure margin and sub-zero lte thresholds", () => {
  const pressureMeta = getSensorMeta("pressure");
  const pressureRule = { enabled: true, op: "lte" as const, value: 980 };
  assert.equal(getWarningThreshold(pressureRule, pressureMeta.warningMargin), 990);
  assert.equal(
    isPreAlarmWarning(1013, pressureRule, false, pressureMeta.warningMargin),
    false
  );
  assert.equal(
    isPreAlarmWarning(989, pressureRule, false, pressureMeta.warningMargin),
    true
  );

  assert.equal(getWarningThreshold({ enabled: true, op: "lte", value: 0 }), 2);
  assert.equal(getWarningThreshold({ enabled: true, op: "lte", value: -5 }), -3);
});

test("alerts sanitize control chars, redact tokens, and only cooldown after delivery", async () => {
  assert.equal(sanitizeAlertText("node\r\nfake\tline"), "node fake line");
  assert.equal(
    redactSecret("request to https://api.telegram.org/botSECRET_TOK/sendMessage failed", "SECRET_TOK"),
    "request to https://api.telegram.org/bot[REDACTED]/sendMessage failed"
  );

  let callCount = 0;
  const server = http.createServer((_req, res) => {
    callCount++;
    res.statusCode = callCount === 1 ? 500 : 200;
    res.end(callCount === 1 ? "err" : "ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const prevWebhook = process.env.ALERT_WEBHOOK_URL;
  process.env.ALERT_WEBHOOK_URL = `http://127.0.0.1:${addr.port}/hook`;

  const ev = {
    id: 1,
    deviceId: "node-alert-retry",
    sensorType: "temperature",
    eventType: "alarm_triggered" as const,
    severity: "alarm" as const,
    message: "temperature alarm triggered (50.0 C)",
    timestamp: new Date().toISOString(),
  };

  try {
    // 1st attempt fails (HTTP 500) -> cooldown must NOT be locked out
    await dispatchExternalAlerts([ev]);
    // 2nd attempt immediately afterward must still fire and succeed (HTTP 200)
    await dispatchExternalAlerts([ev]);
    // 3rd attempt within 60s cooldown must be suppressed
    await dispatchExternalAlerts([ev]);
    assert.equal(callCount, 2);
  } finally {
    if (prevWebhook === undefined) delete process.env.ALERT_WEBHOOK_URL;
    else process.env.ALERT_WEBHOOK_URL = prevWebhook;
    server.close();
  }
});

test("readJsonWithLimit enforces byte limit and rejects invalid JSON", async () => {
  const tooBig = new Request("http://127.0.0.1/api/login", {
    method: "POST",
    body: JSON.stringify({ pad: "x".repeat(500) }),
  });
  const resBig = await readJsonWithLimit(tooBig, 128);
  assert.equal(resBig.ok, false);
  if (!resBig.ok) assert.equal(resBig.status, 413);

  const badJson = new Request("http://127.0.0.1/api/login", {
    method: "POST",
    body: "{bad",
  });
  const resBad = await readJsonWithLimit(badJson, 128);
  assert.equal(resBad.ok, false);
  if (!resBad.ok) assert.equal(resBad.status, 400);

  const okReq = new Request("http://127.0.0.1/api/login", {
    method: "POST",
    body: JSON.stringify({ ok: true }),
  });
  const resOk = await readJsonWithLimit(okReq, 128);
  assert.equal(resOk.ok, true);
});

test("ingestBatch throws CapacityError when MAX_DEVICES limit is exceeded", () => {
  const prevMax = process.env.MAX_DEVICES;
  process.env.MAX_DEVICES = "1";
  try {
    assert.throws(
      () =>
        ingestBatch({
          deviceId: "node-over-cap",
          items: [{ sensorType: "temperature", value: 22, unit: "C" }],
        }),
      CapacityError
    );
  } finally {
    if (prevMax === undefined) delete process.env.MAX_DEVICES;
    else process.env.MAX_DEVICES = prevMax;
  }
});
