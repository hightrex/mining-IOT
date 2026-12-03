import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import {
  getAllHistories,
  getHistory,
  getLatestReadings,
  getRecentReadings,
  getSensorTypes,
} from "@/lib/db";
import { isValidDeviceId, isValidSensorType } from "@/types/sensor";

const WINDOW_MS: Record<string, number> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};

function resolveSinceIso(
  windowParam: string | null,
  sinceParam: string | null
): string | undefined {
  if (sinceParam) {
    const ms = Date.parse(sinceParam);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  if (windowParam && WINDOW_MS[windowParam]) {
    return new Date(Date.now() - WINDOW_MS[windowParam]).toISOString();
  }
  return undefined;
}

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const rawDeviceId = req.nextUrl.searchParams.get("deviceId");
  const deviceId = rawDeviceId ? rawDeviceId.trim() : undefined;
  if (deviceId && !isValidDeviceId(deviceId)) {
    return NextResponse.json({ error: "invalid deviceId" }, { status: 400 });
  }
  const sensorParam = req.nextUrl.searchParams.get("sensor");
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? 60);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 500) : 60;
  const format = req.nextUrl.searchParams.get("format");
  const recentParam = req.nextUrl.searchParams.get("recent");
  const allHistoryParam = req.nextUrl.searchParams.get("allHistory");
  const sinceIso = resolveSinceIso(
    req.nextUrl.searchParams.get("window"),
    req.nextUrl.searchParams.get("since")
  );

  if (format === "csv") {
    const rows = getRecentReadings(sinceIso ? 5000 : limit, deviceId, sinceIso);
    const header = "id,timestamp,device_id,sensor_type,value,raw_value,unit,alarm,sample_age_ms";
    const lines = rows.map((r) =>
      [
        r.id,
        r.timestamp,
        csvCell(r.deviceId),
        r.sensorType,
        r.value,
        r.rawValue ?? "",
        csvCell(r.unit),
        r.alarm ? "1" : "0",
        r.sampleAgeMs ?? "",
      ].join(",")
    );
    const csv = [header, ...lines].join("\n");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mine-telemetry-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  if (recentParam !== null) {
    const recent = getRecentReadings(limit, deviceId, sinceIso);
    return NextResponse.json({ recent });
  }

  if (allHistoryParam !== null) {
    const histories = getAllHistories(limit, deviceId, sinceIso);
    const sensorTypes = getSensorTypes(deviceId);
    return NextResponse.json({ histories, sensorTypes });
  }

  if (sensorParam) {
    if (!isValidSensorType(sensorParam)) {
      return NextResponse.json({ error: "invalid sensor type" }, { status: 400 });
    }
    const history = getHistory(sensorParam, limit, deviceId, sinceIso);
    return NextResponse.json({ history });
  }

  const latest = getLatestReadings(deviceId);
  const sensorTypes = getSensorTypes(deviceId);
  return NextResponse.json({ latest, sensorTypes });
}

function csvCell(value: string): string {
  if (/[,"\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
