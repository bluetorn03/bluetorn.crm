/**
 * Self-check suite for src/lib/server-guard.ts
 * Verifies scanner fast-rejects, soft IP rate limiting, auth TTL cache invalidation,
 * and CRON_SECRET + cooldown validation without touching a database.
 */
import assert from "node:assert/strict";
import {
  checkRateLimit,
  extractClientIp,
  getCachedAuth,
  invalidateCachedAuth,
  isAuthorizedCronRequest,
  isScannerProbePath,
  resetCronCooldownForTesting,
  resetRateLimitCacheForTesting,
  setCachedAuth,
  shouldAllowCronRun,
} from "../src/lib/server-guard.ts";

// 1. Scanner / bot probe filtering
const blockedPaths = [
  "/wp-admin/install.php",
  "/wp-login.php",
  "/wp-content/plugins/foo.js",
  "/xmlrpc.php",
  "/.env",
  "/.git/config",
  "/.git%2fHEAD",
  "/phpmyadmin/index.php",
  "/admin/shell.php",
  "/backup.sql",
];
for (const p of blockedPaths) {
  assert.equal(isScannerProbePath(p), true, `Expected scanner path to be blocked: ${p}`);
}

const allowedPaths = [
  "/",
  "/app",
  "/app/customers/cust-123",
  "/app/finance/invoices/new",
  "/admin/workspaces",
  "/invoice/inv-999",
  "/setup",
  "/forgot-password",
  "/_serverFn/something",
  "/api/uploads/ws-1/abc-123.pdf",
  "/favicon.png",
  "/assets/app-123.js",
  "/robots.txt",
];
for (const p of allowedPaths) {
  assert.equal(isScannerProbePath(p), false, `Expected app path to be allowed: ${p}`);
}

// 2. Client IP extraction & soft fixed-window rate limiter
assert.equal(extractClientIp(new Headers({ "cf-connecting-ip": "1.2.3.4" })), "1.2.3.4");
assert.equal(
  extractClientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" })),
  "5.6.7.8",
);
assert.equal(extractClientIp(new Headers()), "unknown");

resetRateLimitCacheForTesting();
assert.equal(checkRateLimit("login:unknown", 1, 60_000), true);
assert.equal(checkRateLimit("login:unknown", 1, 60_000), true);

assert.equal(checkRateLimit("login:203.0.113.1:ws", 2, 10_000, 1000), true);
assert.equal(checkRateLimit("login:203.0.113.1:ws", 2, 10_000, 2000), true);
assert.equal(checkRateLimit("login:203.0.113.1:ws", 2, 10_000, 3000), false);
assert.equal(checkRateLimit("login:203.0.113.1:ws", 2, 10_000, 11_001), true);

// 3. Auth cache store & invalidation
invalidateCachedAuth();
setCachedAuth({ userId: "u1", workspaceId: "ws1", isActive: true, role: "owner" });
setCachedAuth({ userId: "u2", workspaceId: "ws1", isActive: true, role: "employee" });
assert.deepEqual(getCachedAuth("u1"), {
  userId: "u1",
  workspaceId: "ws1",
  isActive: true,
  role: "owner",
});
invalidateCachedAuth("u1");
assert.equal(getCachedAuth("u1"), undefined);
assert.equal(getCachedAuth("u2")?.role, "employee");
invalidateCachedAuth();
assert.equal(getCachedAuth("u2"), undefined);

// 4. Cron secret authorization & cooldown
const prevSecret = process.env["CRON_SECRET"];
try {
  delete process.env["CRON_SECRET"];
  assert.equal(
    isAuthorizedCronRequest(new Request("https://example.com/api/cron/cleanup-chat")),
    true,
  );

  process.env["CRON_SECRET"] = "topsecret-token-123";
  assert.equal(
    isAuthorizedCronRequest(new Request("https://example.com/api/cron/cleanup-chat")),
    false,
  );
  assert.equal(
    isAuthorizedCronRequest(
      new Request("https://example.com/api/cron/cleanup-chat", {
        headers: { authorization: "Bearer topsecret-token-123" },
      }),
    ),
    true,
  );
  assert.equal(
    isAuthorizedCronRequest(
      new Request("https://example.com/api/cron/cleanup-chat", {
        headers: { "x-cron-secret": "ééééééééééééééééééé" }, // multi-byte UTF-8 check
      }),
    ),
    false,
  );
  assert.equal(
    isAuthorizedCronRequest(
      new Request("https://example.com/api/cron/cleanup-chat?secret=topsecret-token-123"),
    ),
    true,
  );
} finally {
  if (prevSecret === undefined) delete process.env["CRON_SECRET"];
  else process.env["CRON_SECRET"] = prevSecret;
}

resetCronCooldownForTesting();
assert.equal(shouldAllowCronRun(5 * 60 * 1000, 10_000_000), true);
assert.equal(shouldAllowCronRun(5 * 60 * 1000, 10_060_000), false);
assert.equal(shouldAllowCronRun(5 * 60 * 1000, 10_300_000), true);

console.log("OK: All server-guard self-checks passed.");
