import { createHmac, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

const SESSION_COOKIE = "mom_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hour shift-length session

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET is not set. Copy .env.example to .env.local.");
  }
  return secret;
}

/**
 * Session token format: "<expiryEpochMs>.<hmacSignature>"
 * We sign the expiry rather than storing server-side session state, which
 * keeps the demo stateless and easy to reason about in an interview.
 */
export function createSessionToken(): string {
  const expiry = Date.now() + SESSION_TTL_MS;
  const signature = sign(String(expiry));
  return `${expiry}.${signature}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const [expiryStr, signature] = token.split(".");
  if (!expiryStr || !signature) return false;

  const expected = sign(expiryStr);
  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return false;

  const expiry = Number(expiryStr);
  return Number.isFinite(expiry) && Date.now() < expiry;
}

function sign(value: string): string {
  return createHmac("sha256", getSessionSecret()).update(value).digest("hex");
}

export function isDashboardRequestAuthenticated(req: NextRequest): boolean {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export { SESSION_COOKIE, SESSION_TTL_MS };

/**
 * Constant-time API key check for device ingest requests. A plain `===`
 * comparison leaks timing information about how many leading characters
 * matched, which matters for a credential like this even in a demo.
 */
export function isValidApiKey(providedKey: string | null): boolean {
  const expected = process.env.INGEST_API_KEY;
  if (!expected || !providedKey) return false;

  const a = Buffer.from(providedKey);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
