import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import {
  getAlarmAcks,
  getDeviceThresholdOverrides,
  getDevices,
  getEvents,
  getGlobalThresholds,
  getLatestAlarmTriggerTimes,
} from "@/lib/db";
import { ensureOfflineMonitorStarted } from "@/lib/offlineMonitor";
import { isValidDeviceId } from "@/types/sensor";

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const rawDeviceId = req.nextUrl.searchParams.get("deviceId");
  const deviceId = rawDeviceId ? rawDeviceId.trim() : undefined;
  if (deviceId && !isValidDeviceId(deviceId)) {
    return NextResponse.json({ error: "invalid deviceId" }, { status: 400 });
  }

  ensureOfflineMonitorStarted();

  return NextResponse.json({
    devices: getDevices(),
    events: getEvents(50, deviceId),
    thresholds: getGlobalThresholds(),
    deviceOverrides: getDeviceThresholdOverrides(),
    acks: getAlarmAcks(),
    alarmStarts: getLatestAlarmTriggerTimes(deviceId),
  });
}
