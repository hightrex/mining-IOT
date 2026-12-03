import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { getDevices, getEvents, getThresholds } from "@/lib/db";

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const deviceId = req.nextUrl.searchParams.get("deviceId") || undefined;

  return NextResponse.json({
    devices: getDevices(),
    events: getEvents(50, deviceId),
    thresholds: getThresholds(),
  });
}
