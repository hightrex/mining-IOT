import { NextRequest, NextResponse } from "next/server";
import {
  isDashboardRequestAuthenticated,
  isSameOriginRequest,
} from "@/lib/auth";
import { acknowledgeAlarms } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";
import { readJsonWithLimit } from "@/lib/request";
import { isValidDeviceId } from "@/types/sensor";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const bodyRes = await readJsonWithLimit(req, 4096, { allowEmpty: true });
  if (!bodyRes.ok) {
    return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
  }
  const body =
    bodyRes.data && typeof bodyRes.data === "object"
      ? (bodyRes.data as { deviceId?: unknown })
      : {};
  let deviceId = "all";
  if (body.deviceId !== undefined) {
    if (typeof body.deviceId !== "string") {
      return NextResponse.json({ error: "invalid deviceId" }, { status: 400 });
    }
    const trimmed = body.deviceId.trim();
    if (trimmed && trimmed !== "all" && !isValidDeviceId(trimmed)) {
      return NextResponse.json({ error: "invalid deviceId" }, { status: 400 });
    }
    if (trimmed) {
      deviceId = trimmed;
    }
  }

  const { event, acks } = acknowledgeAlarms(deviceId);

  readingBus.publish({ type: "event", event });
  readingBus.publish({ type: "ack", acks });

  return NextResponse.json({ ok: true, event, acks });
}
