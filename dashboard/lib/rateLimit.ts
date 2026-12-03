import type { NextRequest } from "next/server";

interface RateBucket {
  count: number;
  resetAtMs: number;
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILURES_PER_IP = 10;
const MAX_FAILURES_GLOBAL = 50;
const GLOBAL_KEY = "__global__";

const buckets = new Map<string, RateBucket>();

function pruneExpired(nowMs: number): void {
  if (buckets.size < 256) return;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAtMs <= nowMs) {
      buckets.delete(key);
    }
  }
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

function getActiveBucket(key: string, nowMs: number): RateBucket | null {
  const bucket = buckets.get(key);
  if (!bucket) return null;
  if (bucket.resetAtMs <= nowMs) {
    buckets.delete(key);
    return null;
  }
  return bucket;
}

function incrementBucket(key: string, nowMs: number): void {
  const existing = getActiveBucket(key, nowMs);
  if (existing) {
    existing.count++;
    return;
  }
  buckets.set(key, { count: 1, resetAtMs: nowMs + WINDOW_MS });
}

export function checkLoginRateLimit(
  ip: string,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec?: number } {
  const ipBucket = getActiveBucket(ip, nowMs);
  if (ipBucket && ipBucket.count >= MAX_FAILURES_PER_IP) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((ipBucket.resetAtMs - nowMs) / 1000)),
    };
  }

  const globalBucket = getActiveBucket(GLOBAL_KEY, nowMs);
  if (globalBucket && globalBucket.count >= MAX_FAILURES_GLOBAL) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((globalBucket.resetAtMs - nowMs) / 1000)),
    };
  }

  return { allowed: true };
}

export function recordLoginFailure(ip: string, nowMs = Date.now()): void {
  pruneExpired(nowMs);
  incrementBucket(ip, nowMs);
  incrementBucket(GLOBAL_KEY, nowMs);
}

export function clearLoginFailures(ip: string): void {
  buckets.delete(ip);
}
