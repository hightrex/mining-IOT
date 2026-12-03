import { NextRequest, NextResponse } from "next/server";
import {
  constantTimeEqual,
  createSessionToken,
  isHttpsRequest,
  isSameOriginRequest,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from "@/lib/auth";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from "@/lib/rateLimit";
import { readJsonWithLimit } from "@/lib/request";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const expectedUser = process.env.DASHBOARD_USER?.trim() ?? "";
  const expectedPass = process.env.DASHBOARD_PASS?.trim() ?? "";

  if (!expectedUser || !expectedPass) {
    console.error("DASHBOARD_USER or DASHBOARD_PASS is not configured.");
    return NextResponse.json(
      { error: "authentication not configured" },
      { status: 503 }
    );
  }

  const clientIp = getClientIp(req);
  const limit = checkLoginRateLimit(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "too many failed login attempts" },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec ?? 60) },
      }
    );
  }

  const bodyRes = await readJsonWithLimit(req, 4096);
  if (!bodyRes.ok) {
    return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
  }
  const { username, password } =
    bodyRes.data && typeof bodyRes.data === "object"
      ? (bodyRes.data as { username?: unknown; password?: unknown })
      : {};

  const userOk =
    typeof username === "string" &&
    username.length > 0 &&
    constantTimeEqual(username, expectedUser);
  const passOk =
    typeof password === "string" &&
    password.length > 0 &&
    constantTimeEqual(password, expectedPass);

  if (!userOk || !passOk) {
    recordLoginFailure(clientIp);
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  }

  clearLoginFailures(clientIp);
  const token = createSessionToken(expectedUser);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: isHttpsRequest(req),
    maxAge: SESSION_TTL_MS / 1000,
    path: "/",
  });
  return res;
}
