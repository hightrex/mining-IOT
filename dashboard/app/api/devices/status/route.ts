import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidApiKey } from "@/lib/auth";
import { dispatchExternalAlerts } from "@/lib/alerts";
import { markDeviceLinkState } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";
import { readJsonWithLimit } from "@/lib/request";
import { isValidDeviceId } from "@/types/sensor";

const statusSchema = z.object({
  device_id: z.string().refine(isValidDeviceId, "invalid device_id"),
  status: z.enum(["online", "offline"]),
  reason: z.string().max(128).optional(),
});

export async function POST(req: NextRequest) {
  const apiKey = req.headers.get("x-api-key");
  if (!isValidApiKey(apiKey)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const bodyRes = await readJsonWithLimit(req, 4096);
  if (!bodyRes.ok) {
    return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
  }
  const parsed = statusSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { device, event } = markDeviceLinkState(
    parsed.data.device_id,
    parsed.data.status,
    parsed.data.reason
  );

  if (!device) {
    return NextResponse.json({ ok: true, updated: false });
  }

  readingBus.publish({
    type: "telemetry",
    device,
    readings: [],
    events: event ? [event] : [],
  });

  if (event) {
    void dispatchExternalAlerts([event]);
  }

  return NextResponse.json({ ok: true, updated: true, status: device.status });
}
