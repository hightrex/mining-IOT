import { NextRequest, NextResponse } from "next/server";
import {
  constantTimeEqual,
  createSessionToken,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  const expectedUser = process.env.DASHBOARD_USER?.trim() ?? "";
  const expectedPass = process.env.DASHBOARD_PASS?.trim() ?? "";

  if (!expectedUser || !expectedPass) {
    console.error("DASHBOARD_USER or DASHBOARD_PASS is not configured.");
    return NextResponse.json(
      { error: "authentication not configured" },
      { status: 503 }
    );
  }

  const { username, password } = await req.json().catch(() => ({}));

  const userOk =
    typeof username === "string" &&
    username.length > 0 &&
    constantTimeEqual(username, expectedUser);
  const passOk =
    typeof password === "string" &&
    password.length > 0 &&
    constantTimeEqual(password, expectedPass);

  if (!userOk || !passOk) {
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  }

  const token = createSessionToken();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    maxAge: SESSION_TTL_MS / 1000,
    path: "/",
  });
  return res;
}
