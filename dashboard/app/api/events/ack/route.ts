import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { acknowledgeAlarms } from "@/lib/db";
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

  const { event, acks } = acknowledgeAlarms(deviceId);

  readingBus.publish({ type: "event", event });
  readingBus.publish({ type: "ack", acks });

  return NextResponse.json({ ok: true, event, acks });
}
