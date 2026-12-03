import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  isDashboardRequestAuthenticated,
  isSameOriginRequest,
  isValidApiKey,
} from "@/lib/auth";
import {
  clearDeviceThresholds,
  getDeviceThresholdOverrides,
  getGlobalThresholds,
  getThresholds,
  updateThresholds,
} from "@/lib/db";
import { readingBus } from "@/lib/eventBus";
import { publishThresholdConfigs } from "@/lib/mqttPublisher";
import { readJsonWithLimit } from "@/lib/request";
import { isValidDeviceId, isValidSensorType } from "@/types/sensor";

const ruleSchema = z.object({
  enabled: z.boolean(),
  op: z.enum(["gte", "lte", "eq"]),
  value: z.number().finite().min(-10000).max(100000),
  hysteresis: z.number().finite().min(0).max(10000).optional(),
  debounceCount: z.number().int().min(1).max(20).optional(),
});

const legacyThresholdSchema = z.object({
  temperatureMax: z.number().finite().min(-20).max(120),
  humidityMax: z.number().finite().min(10).max(100),
  waterLevelMax: z.number().finite().min(1).max(100),
  vibrationAlarm: z.boolean(),
});

const dynamicThresholdSchema = z
  .record(z.string(), ruleSchema)
  .refine(
    (obj) => Object.keys(obj).every((k) => isValidSensorType(k)),
    "invalid sensor_type key in thresholds"
  );

const scopedThresholdSchema = z
  .object({
    scope: z
      .string()
      .trim()
      .default("global")
      .refine((s) => s === "global" || isValidDeviceId(s), "invalid scope"),
    clearOverride: z.boolean().optional(),
    thresholds: dynamicThresholdSchema.optional(),
  })
  .refine(
    (obj) => obj.clearOverride === true || obj.thresholds !== undefined,
    "thresholds required unless clearOverride is true"
  );

const thresholdPayloadSchema = z.union([
  scopedThresholdSchema,
  dynamicThresholdSchema,
  legacyThresholdSchema,
]);

export async function GET(req: NextRequest) {
  const authed =
    isDashboardRequestAuthenticated(req) ||
    isValidApiKey(req.headers.get("x-api-key"));
  if (!authed) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const rawDeviceId = req.nextUrl.searchParams.get("deviceId");
  const deviceId = rawDeviceId ? rawDeviceId.trim() : undefined;
  if (deviceId && !isValidDeviceId(deviceId)) {
    return NextResponse.json({ error: "invalid deviceId" }, { status: 400 });
  }
  return NextResponse.json({
    thresholds: getThresholds(deviceId),
    globalThresholds: getGlobalThresholds(),
    deviceOverrides: getDeviceThresholdOverrides(),
  });
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const bodyRes = await readJsonWithLimit(req, 65_536);
  if (!bodyRes.ok) {
    return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
  }
  const parsed = thresholdPayloadSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid thresholds", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let scope = "global";
  let effectiveThresholds;
  let clearedDeviceId: string | undefined;

  if ("scope" in parsed.data && typeof parsed.data.scope === "string") {
    scope = parsed.data.scope.trim() || "global";
    if (parsed.data.clearOverride && scope !== "global") {
      effectiveThresholds = clearDeviceThresholds(scope);
      clearedDeviceId = scope;
    } else {
      effectiveThresholds = updateThresholds(
        parsed.data.thresholds ?? {},
        scope === "global" ? undefined : scope
      );
    }
  } else {
    effectiveThresholds = updateThresholds(parsed.data);
  }

  const globalThresholds = getGlobalThresholds();
  const deviceOverrides = getDeviceThresholdOverrides();

  readingBus.publish({
    type: "thresholds",
    thresholds: globalThresholds,
    deviceOverrides,
  });

  const mqttRes = await publishThresholdConfigs(
    globalThresholds,
    deviceOverrides,
    clearedDeviceId
  );

  return NextResponse.json({
    ok: true,
    scope,
    thresholds: effectiveThresholds,
    globalThresholds,
    deviceOverrides,
    mqttPublished: mqttRes.published,
  });
}
