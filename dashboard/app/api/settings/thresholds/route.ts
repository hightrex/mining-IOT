import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isDashboardRequestAuthenticated, isValidApiKey } from "@/lib/auth";
import { getThresholds, updateThresholds } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";
import { isValidSensorType } from "@/types/sensor";

const ruleSchema = z.object({
  enabled: z.boolean(),
  op: z.enum(["gte", "lte", "eq"]),
  value: z.number().finite().min(-10000).max(100000),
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

const thresholdPayloadSchema = z.union([dynamicThresholdSchema, legacyThresholdSchema]);

export async function GET(req: NextRequest) {
  const authed =
    isDashboardRequestAuthenticated(req) ||
    isValidApiKey(req.headers.get("x-api-key"));
  if (!authed) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ thresholds: getThresholds() });
}

export async function PUT(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = thresholdPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid thresholds", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const thresholds = updateThresholds(parsed.data);
  readingBus.publish({ type: "thresholds", thresholds });

  return NextResponse.json({ ok: true, thresholds });
}
