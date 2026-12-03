import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { getThresholds, updateThresholds } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";

const thresholdSchema = z.object({
  temperatureMax: z.number().finite().min(-20).max(120),
  humidityMax: z.number().finite().min(10).max(100),
  waterLevelMax: z.number().finite().min(1).max(100),
  vibrationAlarm: z.boolean(),
});

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ thresholds: getThresholds() });
}

export async function PUT(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = thresholdSchema.safeParse(body);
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
