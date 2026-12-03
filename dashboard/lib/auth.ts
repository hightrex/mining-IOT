import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

const SESSION_COOKIE = "mom_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hour shift-length session
const COMPARE_KEY = randomBytes(32);

export function constantTimeEqual(a: string, b: string): boolean {
  const macA = createHmac("sha256", COMPARE_KEY).update(a).digest();
  const macB = createHmac("sha256", COMPARE_KEY).update(b).digest();
  return timingSafeEqual(macA, macB);
}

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
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expiryStr, signature] = parts;
  if (!expiryStr || !signature || !/^\d+$/.test(expiryStr)) return false;

  const expected = sign(expiryStr);
  if (!constantTimeEqual(signature, expected)) return false;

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
 * Constant-time API key check for device ingest requests. Comparing HMAC
 * digests of fixed length prevents leaking both character prefix and length
 * timing information.
 */
export function isValidApiKey(providedKey: string | null): boolean {
  const expected = process.env.INGEST_API_KEY?.trim();
  if (!expected || !providedKey) return false;

  return constantTimeEqual(providedKey, expected);
}
