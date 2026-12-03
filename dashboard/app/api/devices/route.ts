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
import { ensureOfflineMonitorStarted, runOfflineSweep } from "@/lib/offlineMonitor";

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  ensureOfflineMonitorStarted();
  runOfflineSweep();

  const deviceId = req.nextUrl.searchParams.get("deviceId") || undefined;

  return NextResponse.json({
    devices: getDevices(),
    events: getEvents(50, deviceId),
    thresholds: getGlobalThresholds(),
    deviceOverrides: getDeviceThresholdOverrides(),
    acks: getAlarmAcks(),
    alarmStarts: getLatestAlarmTriggerTimes(deviceId),
  });
}
