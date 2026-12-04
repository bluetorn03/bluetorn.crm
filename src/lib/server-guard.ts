/**
 * BLUETORN CRM — Lightweight Server Traffic & Resource Guards
 *
 * Server-only module using bounded LRU caches for:
 * 1. Fast-rejecting bot/CMS scanner probes before SSR/MySQL execution.
 * 2. Soft IP rate limiting for public/auth endpoints (never blocks logged-in CRM traffic).
 * 3. Short-TTL identity/role cache to cut per-_serverFn MySQL auth queries.
 * 4. Optional CRON_SECRET verification and cooldown protection.
 */
import crypto from "node:crypto";
import { LRUCache } from "lru-cache";

export type CachedAuthRecord = {
  userId: string;
  workspaceId: string | null;
  isActive: boolean;
  role: "super_admin" | "owner" | "manager" | "employee";
};

const SCANNER_PREFIX_RE =
  /^\/+(?:wp-admin|wp-content|wp-includes|wp-login|wp-cron|wp-json|xmlrpc|phpmyadmin|pma|adminer|myadmin|cgi-bin|vendor\/phpunit|actuator|boaform|solr|hnap1)(?:\/|$|\.)/i;
const SCANNER_DOTFILE_RE = /^\/+\.(?:git|env|svn|hg|ds_store|htaccess|htpasswd)(?:\/|$|\.)/i;
const SCANNER_EXT_RE = /\.(?:php[0-9]?|phtml|phar|asp|aspx|jsp|cgi|pl|sql|bak|swp|old|orig)$/i;

/**
 * Returns true for obvious vulnerability scanner / CMS probes that cannot
 * map to any route in this Node/React CRM application.
 */
export function isScannerProbePath(rawPathname: string): boolean {
  let pathname = rawPathname;
  try {
    pathname = decodeURIComponent(rawPathname);
  } catch {
    // Malformed percent-encoding in scanner URLs falls through to regex check
  }
  const normalized = pathname.trim();
  if (!normalized || normalized === "/") return false;
  return (
    SCANNER_PREFIX_RE.test(normalized) ||
    SCANNER_DOTFILE_RE.test(normalized) ||
    SCANNER_EXT_RE.test(normalized)
  );
}

/** Extracts client IP from standard proxy headers; returns "unknown" if unavailable. */
export function extractClientIp(headers: Headers | { get(name: string): string | null }): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

type RateBucket = {
  count: number;
  resetAt: number;
};

const rateLimitCache = new LRUCache<string, RateBucket>({
  max: 5000,
  ttl: 5 * 60 * 1000,
});

/**
 * Fixed-window soft rate limiter. Fails open if client IP cannot be determined
 * or if unexpected cache errors occur, so legitimate office NAT users are never locked out.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
): boolean {
  try {
    if (!key || key.endsWith(":unknown")) return true;
    const existing = rateLimitCache.get(key);
    if (!existing || now >= existing.resetAt) {
      rateLimitCache.set(key, { count: 1, resetAt: now + windowMs }, { ttl: windowMs });
      return true;
    }
    if (existing.count >= maxRequests) {
      return false;
    }
    existing.count += 1;
    rateLimitCache.set(key, existing, { ttl: Math.max(1, existing.resetAt - now) });
    return true;
  } catch {
    return true;
  }
}

export function resetRateLimitCacheForTesting(): void {
  rateLimitCache.clear();
}

const AUTH_CACHE_TTL_MS = 15_000;
const authCache = new LRUCache<string, CachedAuthRecord>({
  max: 2000,
  ttl: AUTH_CACHE_TTL_MS,
});

export function getCachedAuth(userId: string): CachedAuthRecord | undefined {
  return authCache.get(userId);
}

export function setCachedAuth(record: CachedAuthRecord): void {
  authCache.set(record.userId, record);
}

export function invalidateCachedAuth(userId?: string): void {
  if (userId) {
    authCache.delete(userId);
  } else {
    authCache.clear();
  }
}

/**
 * Validates optional CRON_SECRET on /api/cron/cleanup-chat.
 * Preserves compatibility if CRON_SECRET is unset in Hostinger env vars.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env["CRON_SECRET"]?.trim();
  if (!secret) return true;

  const url = new URL(request.url);
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const candidate =
    bearer ||
    request.headers.get("x-cron-secret")?.trim() ||
    url.searchParams.get("secret")?.trim() ||
    "";

  const a = Buffer.from(candidate);
  const b = Buffer.from(secret);
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let lastCronRunAt = 0;

export function shouldAllowCronRun(minIntervalMs = 5 * 60 * 1000, now = Date.now()): boolean {
  if (now - lastCronRunAt < minIntervalMs) {
    return false;
  }
  lastCronRunAt = now;
  return true;
}

export function resetCronCooldownForTesting(): void {
  lastCronRunAt = 0;
}
