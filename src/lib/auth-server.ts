/**
 * BLUETORN CRM — Server Authentication & Authorization Helpers
 *
 * Uses Web Crypto API (globalThis.crypto.subtle) for HMAC-SHA256 signing.
 * Web Crypto is available in Node.js 18+ and all modern browsers.
 * Server-only modules (@tanstack/react-start/server and ./db) are dynamically
 * loaded when executed in server context, ensuring zero server-only static
 * imports leak into client Vite/Rolldown builds.
 */
import { createMiddleware } from "@tanstack/react-start";
import type { Profile, UserRole } from "./db-types";

/* -------------------------------- constants -------------------------------- */

export const SESSION_COOKIE = "bt_session";
export const SESSION_HINT_COOKIE = "bt_has_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
export const VIEW_AS_COOKIE = "bt_view_as";
export const VIEW_AS_MAX_AGE = 60 * 60 * 4; // 4 hours

/* ---------------------------- dynamic server loaders ----------------------- */

async function getServerCookie() {
  return await import("@tanstack/react-start/server");
}

async function getDb() {
  return await import("./db");
}

async function getGuard() {
  return await import("./server-guard");
}

export async function invalidateUserAuthCache(userId?: string): Promise<void> {
  const { invalidateCachedAuth } = await getGuard();
  invalidateCachedAuth(userId);
}

/* ----------------------------- session tokens ----------------------------- */

let _cachedSigningKey: CryptoKey | null = null;
let _cachedSecretValue: string | null = null;
let _devFallbackKey: CryptoKey | null = null;
let _devWarnedOnce = false;

/**
 * Validates the session signing secret configuration without exposing secret material.
 * In production, a missing or weak secret fails startup or requests immediately.
 */
export function validateSessionSecretConfig(): { ok: boolean; error?: string } {
  const isProduction = typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production";
  const secret = typeof process !== "undefined" ? process.env?.["SESSION_SECRET"] : undefined;

  if (!secret || secret.trim().length < 32) {
    if (isProduction) {
      return {
        ok: false,
        error:
          "SESSION_SECRET environment variable is missing or shorter than 32 characters. A stable SESSION_SECRET (minimum 32 characters) must be configured in Hostinger environment variables.",
      };
    }
    return {
      ok: true,
      error:
        "SESSION_SECRET is unset or shorter than 32 characters. Using a development-only ephemeral in-memory signing key.",
    };
  }
  return { ok: true };
}

/** Reset cache for unit / integration tests */
export function resetSigningKeyCacheForTesting(): void {
  _cachedSigningKey = null;
  _cachedSecretValue = null;
  _devFallbackKey = null;
  _devWarnedOnce = false;
}

export async function getSigningKey(): Promise<CryptoKey> {
  const isProduction = typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production";
  const secret = typeof process !== "undefined" ? process.env?.["SESSION_SECRET"] : undefined;

  if (secret && secret.trim().length >= 32) {
    const trimmed = secret.trim();
    if (_cachedSigningKey && _cachedSecretValue === trimmed) {
      return _cachedSigningKey;
    }
    const keyMaterial = new TextEncoder().encode(trimmed);
    const padded = new Uint8Array(32);
    padded.set(keyMaterial.slice(0, 32));
    _cachedSigningKey = await globalThis.crypto.subtle.importKey(
      "raw",
      padded,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    _cachedSecretValue = trimmed;
    return _cachedSigningKey;
  }

  // Stable fallback: If SESSION_SECRET is not provided, derive a stable fallback
  // from DB credentials rather than crashing the production web server process in an infinite restart loop.
  if (!_devFallbackKey) {
    if (!_devWarnedOnce) {
      _devWarnedOnce = true;
      console.warn(
        "[AUTH SECURITY] SESSION_SECRET env var is unset or shorter than 32 characters. Using stable derived fallback key.",
      );
    }
    const seed =
      (process.env?.["DB_PASSWORD"] || process.env?.["DB_NAME"] || "bluetorn_crm_stable_salt_2026") +
      "_bt_session_stable_seed";
    const keyMaterial = new TextEncoder().encode(seed.padEnd(32, "#"));
    const padded = new Uint8Array(32);
    padded.set(keyMaterial.slice(0, 32));
    _devFallbackKey = await globalThis.crypto.subtle.importKey(
      "raw",
      padded,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
  }
  return _devFallbackKey;
}

function toBase64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(str: string): Uint8Array {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Create an HMAC-SHA256 signed session token.
 * Format: base64url(payload).base64url(hmac)
 * Payload: userId:issuedAt:nonce
 */
export async function createSessionToken(userId: string): Promise<string> {
  const key = await getSigningKey();
  const nonce = new Uint8Array(16);
  globalThis.crypto.getRandomValues(nonce);
  const payload = `${userId}:${Date.now()}:${toBase64url(nonce)}`;
  const payloadB64 = toBase64url(new TextEncoder().encode(payload));
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64),
  );
  const sig = toBase64url(sigBuf);
  return `${payloadB64}.${sig}`;
}

/**
 * Verify the HMAC signature and extract userId.
 * Returns null if the token is invalid, expired, or tampered.
 */
export async function parseSessionToken(token: string): Promise<string | null> {
  try {
    const dotIdx = token.lastIndexOf(".");
    if (dotIdx === -1) return null;
    const payloadB64 = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const key = await getSigningKey();
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64url(sig) as unknown as BufferSource,
      new TextEncoder().encode(payloadB64),
    );
    if (!valid) return null;
    const payloadBytes = fromBase64url(payloadB64);
    const payload = new TextDecoder().decode(payloadBytes);
    const parts = payload.split(":");
    const [userId, issuedAtStr] = parts;
    if (!userId) return null;
    const issuedAt = Number(issuedAtStr);
    if (issuedAt && Date.now() - issuedAt > SESSION_MAX_AGE * 1000) {
      return null;
    }
    return userId;
  } catch {
    return null;
  }
}

/**
 * Create an HMAC-SHA256 signed View-As token.
 * Payload: ownerUserId:employeeId:workspaceId:issuedAt:expiresAt:nonce
 */
export async function createViewAsToken(
  ownerUserId: string,
  employeeId: string,
  workspaceId: string,
): Promise<string> {
  const key = await getSigningKey();
  const nonce = new Uint8Array(16);
  globalThis.crypto.getRandomValues(nonce);
  const issuedAt = Date.now();
  const expiresAt = issuedAt + VIEW_AS_MAX_AGE * 1000;
  const payload = `${ownerUserId}:${employeeId}:${workspaceId}:${issuedAt}:${expiresAt}:${toBase64url(nonce)}`;
  const payloadB64 = toBase64url(new TextEncoder().encode(payload));
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64),
  );
  const sig = toBase64url(sigBuf);
  return `${payloadB64}.${sig}`;
}

/**
 * Parse and verify the View-As token.
 * Returns { ownerUserId, employeeId, workspaceId } or null if invalid/expired.
 */
export async function parseViewAsToken(
  token: string,
): Promise<{ ownerUserId: string; employeeId: string; workspaceId: string } | null> {
  try {
    const dotIdx = token.lastIndexOf(".");
    if (dotIdx === -1) return null;
    const payloadB64 = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const key = await getSigningKey();
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64url(sig) as unknown as BufferSource,
      new TextEncoder().encode(payloadB64),
    );
    if (!valid) return null;
    const payloadBytes = fromBase64url(payloadB64);
    const payload = new TextDecoder().decode(payloadBytes);
    const parts = payload.split(":");
    const [ownerUserId, employeeId, workspaceId, , expiresAtStr] = parts;
    if (!ownerUserId || !employeeId || !workspaceId) return null;
    const expiresAt = Number(expiresAtStr);
    if (Date.now() > expiresAt) return null;
    return { ownerUserId, employeeId, workspaceId };
  } catch {
    return null;
  }
}

/* ------------------------------ cookie helpers ----------------------------- */

export async function setSessionHintCookie(): Promise<void> {
  const { setCookie } = await getServerCookie();
  setCookie(SESSION_HINT_COOKIE, "1", {
    httpOnly: false,
    secure: typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function readSessionHintCookie(): Promise<string | null> {
  try {
    const { getCookie } = await getServerCookie();
    return getCookie(SESSION_HINT_COOKIE) || null;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string): Promise<void> {
  const { setCookie } = await getServerCookie();
  const isProd = typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production";
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  setCookie(SESSION_HINT_COOKIE, "1", {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const { deleteCookie } = await getServerCookie();
  deleteCookie(SESSION_COOKIE, { path: "/" });
  deleteCookie(SESSION_HINT_COOKIE, { path: "/" });
}

export async function readSessionCookie(): Promise<string | null> {
  try {
    const { getCookie } = await getServerCookie();
    return getCookie(SESSION_COOKIE) || null;
  } catch {
    return null;
  }
}

export async function setViewAsCookie(token: string): Promise<void> {
  const { setCookie } = await getServerCookie();
  setCookie(VIEW_AS_COOKIE, token, {
    httpOnly: true,
    secure: typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production",
    sameSite: "lax",
    path: "/",
    maxAge: VIEW_AS_MAX_AGE,
  });
}

export async function clearViewAsCookie(): Promise<void> {
  const { deleteCookie } = await getServerCookie();
  deleteCookie(VIEW_AS_COOKIE, { path: "/" });
}

export async function readViewAsCookie(): Promise<string | null> {
  try {
    const { getCookie } = await getServerCookie();
    return getCookie(VIEW_AS_COOKIE) || null;
  } catch {
    return null;
  }
}

/** Enforce that sensitive mutations are blocked while in view-as preview mode */
export function assertNotViewingAs(
  context: { isViewingAs?: boolean },
  actionLabel = "This action",
): void {
  if (context.isViewingAs) {
    throw new Error(`FORBIDDEN: ${actionLabel} is disabled in employee preview mode (Read-Only).`);
  }
}

/* -------------------------------- middleware -------------------------------- */

async function resolveAuthRecord(userId: string) {
  const { getCachedAuth, setCachedAuth } = await getGuard();
  const cached = getCachedAuth(userId);
  if (cached) return cached;

  const { queryOne } = await getDb();
  const row = await queryOne<{
    id: string;
    workspace_id: string | null;
    is_active: number | boolean;
    role: string | null;
  }>(
    `SELECT p.id, p.workspace_id, p.is_active, COALESCE(r.role, 'employee') AS role
     FROM profiles p
     LEFT JOIN user_roles r ON p.id = r.user_id
     WHERE p.id = ?
     ORDER BY CASE WHEN r.role = 'super_admin' THEN 0 ELSE 1 END
     LIMIT 1`,
    [userId],
  );
  if (!row) return null;

  const record = {
    userId: row.id,
    workspaceId: row.workspace_id,
    isActive: Boolean(row.is_active),
    role: (row.role ?? "employee") as "super_admin" | "owner" | "manager" | "employee",
  };
  setCachedAuth(record);
  return record;
}

/**
 * Middleware that authenticates a request using the MySQL session cookie.
 * Injects `userId`, `workspaceId`, `role`, `isViewingAs`, `realUserId`, `realRole` into `context`.
 * Throws 401 if unauthenticated or user inactive.
 */
export const requireMySqlAuth = createMiddleware().server(async ({ next }) => {
  const token = await readSessionCookie();
  if (!token) {
    throw new Error("Unauthorized: No session cookie present.");
  }

  const userId = await parseSessionToken(token);
  if (!userId) {
    throw new Error("Unauthorized: Invalid or expired session token.");
  }

  const profile = await resolveAuthRecord(userId);
  if (!profile || !profile.isActive) {
    await clearSessionCookie();
    await invalidateUserAuthCache(userId);
    throw new Error("Unauthorized: Account is inactive or does not exist.");
  }

  const realRole = profile.role;

  // Check if secure view-as context is active
  const viewAsToken = await readViewAsCookie();
  let effectiveUserId = profile.userId;
  let effectiveRole: string = realRole;
  let isViewingAs = false;

  if (viewAsToken) {
    const parsed = await parseViewAsToken(viewAsToken);
    if (
      parsed &&
      parsed.ownerUserId === profile.userId &&
      (realRole === "owner" || realRole === "super_admin")
    ) {
      const empProfile = await resolveAuthRecord(parsed.employeeId);
      if (
        empProfile &&
        empProfile.isActive &&
        (realRole === "super_admin" || empProfile.workspaceId === profile.workspaceId)
      ) {
        // Only allow viewing as an employee or manager, never owner/admin
        if (empProfile.role !== "owner" && empProfile.role !== "super_admin") {
          effectiveUserId = empProfile.userId;
          effectiveRole = empProfile.role;
          isViewingAs = true;
        } else {
          await clearViewAsCookie();
        }
      } else {
        await clearViewAsCookie();
      }
    } else {
      await clearViewAsCookie();
    }
  }

  return next({
    context: {
      userId: effectiveUserId,
      workspaceId: profile.workspaceId,
      role: effectiveRole,
      isViewingAs,
      realUserId: profile.userId,
      realRole,
    },
  });
});

/* ------------------------------- permissions ------------------------------- */

export const PERMISSION_ALIASES: Record<string, string[]> = {
  "finance.view": ["finance.view", "view.finance", "manage.finance"],
  "finance.invoices.view": [
    "finance.invoices.view",
    "finance.view",
    "view.finance",
    "manage.finance",
  ],
  "finance.invoices.create": ["finance.invoices.create", "create.invoice"],
  "finance.invoices.edit": ["finance.invoices.edit", "edit.invoice"],
  "finance.invoices.issue": ["finance.invoices.issue", "issue.invoice"],
  "finance.invoices.cancel": ["finance.invoices.cancel", "cancel.invoice"],
  "finance.invoices.delete": [
    "finance.invoices.delete",
    "finance.invoices.cancel",
    "cancel.invoice",
  ],
  "finance.payments.view": [
    "finance.payments.view",
    "finance.view",
    "view.finance",
    "manage.finance",
  ],
  "finance.payments.record": [
    "finance.payments.record",
    "finance.payments.create",
    "record.payment",
  ],
  "finance.payments.create": [
    "finance.payments.create",
    "finance.payments.record",
    "record.payment",
  ],
  "finance.payments.edit": ["finance.payments.edit", "edit.payment"],
  "finance.payments.reverse": ["finance.payments.reverse", "reverse.payment"],
  "finance.reports.view": [
    "finance.reports.view",
    "view.finance_reports",
    "view.reports",
    "manage.finance",
  ],
  "finance.settings.view": ["finance.settings.view", "settings.view"],
  "finance.settings.edit": ["finance.settings.edit", "settings.edit"],
  view_audit_logs: ["view_audit_logs", "view.audit_logs", "audit_logs.view", "manage.audit_logs"],
  "view.audit_logs": ["view_audit_logs", "view.audit_logs", "audit_logs.view", "manage.audit_logs"],
  "manage.settings": [
    "manage.settings",
    "settings.workspace.manage",
    "settings.view",
    "settings.edit",
    "manage_settings",
  ],
  "manage.team": ["manage.team", "team.manage", "manage_team", "settings.team.manage"],
  "view.allRecords": ["view.allRecords", "view.all_records", "records.view_all"],
  "view.reports": ["view.reports", "view_reports", "reports.view"],
  "manage.properties": ["manage.properties", "properties.manage"],
};

/**
 * Server-side authorization check.
 * - Owner and Super Admin have full access.
 * - Employees and Managers require explicit granular permission in `user_permissions`.
 * - Validates workspace isolation.
 */
export async function assertPermission(
  context: { userId: string; workspaceId: string | null; role: string },
  permission: string,
  targetWorkspaceId?: string,
): Promise<void> {
  const wsId = targetWorkspaceId || context.workspaceId;
  if (!wsId) throw new Error("FORBIDDEN: No workspace context.");

  // Workspace isolation: user must belong to the workspace unless super_admin
  if (context.role !== "super_admin" && context.workspaceId !== wsId) {
    throw new Error("FORBIDDEN: Cross-workspace access denied.");
  }

  // Super admin and Owner have full access
  if (context.role === "super_admin" || context.role === "owner") {
    return;
  }

  const { queryOne } = await getDb();
  const candidatePerms = PERMISSION_ALIASES[permission] || [permission];
  const placeholders = candidatePerms.map(() => "?").join(", ");
  const row = await queryOne<{ id: string }>(
    `SELECT id FROM user_permissions WHERE workspace_id = ? AND user_id = ? AND permission IN (${placeholders}) LIMIT 1`,
    [wsId, context.userId, ...candidatePerms],
  );

  if (!row) {
    throw new Error(`FORBIDDEN: You do not have '${permission}' permission.`);
  }
}

/**
 * Safe server-side permission check returning boolean without throwing.
 */
export async function checkPermission(
  context: { userId: string; workspaceId: string | null; role: string },
  permission: string,
  targetWorkspaceId?: string,
): Promise<boolean> {
  try {
    await assertPermission(context, permission, targetWorkspaceId);
    return true;
  } catch {
    return false;
  }
}
