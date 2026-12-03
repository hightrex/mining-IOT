import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";
import {
  createSessionRecord,
  hasActiveSession,
  revokeSessionRecord,
} from "@/lib/db";

const SESSION_COOKIE = "mom_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hour shift-length session
const COMPARE_KEY = randomBytes(32);
const RAW_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,128}$/;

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

function hashSessionToken(rawToken: string): string {
  return createHmac("sha256", getSessionSecret())
    .update(`session:v2:${rawToken}`)
    .digest("hex");
}

/**
 * Generates an opaque 256-bit session token and stores its HMAC digest in
 * SQLite so sessions can be revoked immediately on logout or expiry.
 */
export function createSessionToken(username = "admin"): string {
  const rawToken = randomBytes(32).toString("base64url");
  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  createSessionRecord(hashSessionToken(rawToken), username, expiresAtMs);
  return rawToken;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token || !RAW_TOKEN_REGEX.test(token)) return false;
  return hasActiveSession(hashSessionToken(token));
}

export function revokeSessionToken(token: string | undefined): void {
  if (!token || !RAW_TOKEN_REGEX.test(token)) return;
  revokeSessionRecord(hashSessionToken(token));
}

export function isHttpsRequest(req: NextRequest): boolean {
  if (process.env.FORCE_SECURE_COOKIE === "1") return true;
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;
  return req.nextUrl.protocol === "https:";
}

export function isSameOriginRequest(req: NextRequest): boolean {
  const expectedHost = (
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    req.nextUrl.host
  ).toLowerCase();

  if (!expectedHost) return false;

  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer");
  if (referer !== null) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite !== undefined) {
    return secFetchSite === "same-origin";
  }

  return false;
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
