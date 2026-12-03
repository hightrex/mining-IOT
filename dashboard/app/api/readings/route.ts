import { NextRequest, NextResponse } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { getLatestReadings, getHistory, getRecentReadings } from "@/lib/db";
import { SENSOR_TYPES, type SensorType } from "@/types/sensor";

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const deviceId = req.nextUrl.searchParams.get("deviceId") || undefined;
  const sensorParam = req.nextUrl.searchParams.get("sensor");
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? 60);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 500) : 60;
  const format = req.nextUrl.searchParams.get("format");
  const recentParam = req.nextUrl.searchParams.get("recent");

  if (format === "csv") {
    const rows = getRecentReadings(limit, deviceId);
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
    const recent = getRecentReadings(limit, deviceId);
    return NextResponse.json({ recent });
  }

  if (sensorParam) {
    if (!SENSOR_TYPES.includes(sensorParam as SensorType)) {
      return NextResponse.json({ error: "unknown sensor type" }, { status: 400 });
    }
    const history = getHistory(sensorParam as SensorType, limit, deviceId);
    return NextResponse.json({ history });
  }

  const latest = getLatestReadings(deviceId);
  return NextResponse.json({ latest });
}

function csvCell(value: string): string {
  if (/[,"\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
