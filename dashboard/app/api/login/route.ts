import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_MS } from "@/lib/auth";

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  const { username, password } = await req.json().catch(() => ({}));

  const expectedUser = process.env.DASHBOARD_USER ?? "";
  const expectedPass = process.env.DASHBOARD_PASS ?? "";

  const userOk = typeof username === "string" && safeEqual(username, expectedUser);
  const passOk = typeof password === "string" && safeEqual(password, expectedPass);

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
