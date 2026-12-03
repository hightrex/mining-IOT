import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { insertEvent } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";

export async function POST(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { deviceId?: string };
  const deviceId =
    typeof body.deviceId === "string" && body.deviceId.trim()
      ? body.deviceId.trim()
      : "all";

  const event = insertEvent({
    deviceId,
    sensorType: null,
    eventType: "alarm_acknowledged",
    severity: "info",
    message:
      deviceId === "all"
        ? "Operator acknowledged active site alarms."
        : `Operator acknowledged alarms for ${deviceId}.`,
  });

  readingBus.publish({ type: "event", event });

  return NextResponse.json({ ok: true, event });
}
