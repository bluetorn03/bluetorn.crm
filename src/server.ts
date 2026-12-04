import "./lib/error-capture";

import fs from "node:fs";
import path from "node:path";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { validateSessionSecretConfig } from "./lib/auth-server";
import {
  checkRateLimit,
  extractClientIp,
  isAuthorizedCronRequest,
  isScannerProbePath,
  shouldAllowCronRun,
} from "./lib/server-guard";

// Auto-load .env file if present in working directory or parent
try {
  for (const envPath of [
    path.join(process.cwd(), ".env"),
    path.join(process.cwd(), "..", ".env"),
  ]) {
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx > 0) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
          ) {
            val = val.slice(1, -1);
          }
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    }
  }
} catch {
  // Ignore filesystem errors during early env load
}

// Startup validation: Log warning if SESSION_SECRET is weak, but NEVER crash the process
const authValidation = validateSessionSecretConfig();
if (!authValidation.ok) {
  console.warn(`[STARTUP WARNING] ${authValidation.error}`);
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/* ---------- Uploaded-image serving (/api/uploads/{wsId}/{filename}) --------- */

const UPLOAD_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".txt": "text/plain",
};

async function serveUploadedFile(pathname: string): Promise<Response | null> {
  // Expected: /api/uploads/{workspaceId}/{uuid.ext}
  const trimmed = pathname.replace("/api/uploads/", "");
  const slash = trimmed.indexOf("/");
  if (slash < 1) return null;

  const workspaceId = trimmed.slice(0, slash);
  const filename = trimmed.slice(slash + 1);

  // Security: no path traversal, no nested paths, no empty segments
  if (
    !filename ||
    filename.includes("..") ||
    filename.includes("/") ||
    filename.includes("\\") ||
    !workspaceId ||
    workspaceId.includes("..")
  ) {
    return new Response("Bad request", { status: 400 });
  }

  const path = await import("node:path");
  const ext = path.extname(filename).toLowerCase();
  const mime = UPLOAD_MIME[ext];
  if (!mime) return new Response("Unsupported type", { status: 400 });

  const uploadDir = process.env["UPLOAD_DIR"] || path.join(process.cwd(), "data", "uploads");
  const filePath = path.join(uploadDir, workspaceId, filename);

  try {
    const fsPromises = await import("node:fs/promises");
    const stat = await fsPromises.stat(filePath);
    if (!stat.isFile()) {
      return new Response("Not found", { status: 404 });
    }
    const { Readable } = await import("node:stream");
    const stream = fs.createReadStream(filePath);
    const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    return new Response(webStream, {
      headers: {
        "content-type": mime,
        "cache-control": "public, max-age=31536000, immutable",
        "content-length": String(stat.size),
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

/* ----------------- Scheduled Chat Message Retention Cleanup ---------------- */

let _cleanupIntervalStarted = false;

function ensureChatCleanupJob(): void {
  if (_cleanupIntervalStarted) return;
  _cleanupIntervalStarted = true;

  // Delay initial cleanup after boot so Passenger cold starts serve user requests first
  const initTimer = setTimeout(async () => {
    try {
      const { cleanupExpiredChatMessages } = await import("./lib/chat-cleanup");
      await cleanupExpiredChatMessages();
    } catch (err) {
      console.error("[Server Chat Cleanup] Initial run error:", err);
    }
  }, 60000);
  if (initTimer && typeof initTimer.unref === "function") initTimer.unref();

  const intervalTimer = setInterval(
    async () => {
      try {
        const { cleanupExpiredChatMessages } = await import("./lib/chat-cleanup");
        await cleanupExpiredChatMessages();
      } catch (err) {
        console.error("[Server Chat Cleanup] Interval run error:", err);
      }
    },
    30 * 60 * 1000,
  );
  if (intervalTimer && typeof intervalTimer.unref === "function") intervalTimer.unref();
}

// Start background interval on server load
ensureChatCleanupJob();

/* --------------------------------------------------------------------------- */

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    ensureChatCleanupJob();

    const url = new URL(request.url);

    // Serve uploaded images (property photos, workspace logos)
    // Public endpoints — URLs are UUID-based and unguessable.
    if (url.pathname.startsWith("/api/uploads/")) {
      const uploadResponse = await serveUploadedFile(url.pathname);
      if (uploadResponse) return uploadResponse;
    }

    // Fast-reject WordPress / PHP / dotfile scanner probes before loading TanStack Start SSR
    if (isScannerProbePath(url.pathname)) {
      return new Response("Not found", {
        status: 404,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=3600",
        },
      });
    }

    // Cron endpoint for Hostinger / external webhook triggers
    if (url.pathname === "/api/cron/cleanup-chat") {
      if (!isAuthorizedCronRequest(request)) {
        return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      if (!shouldAllowCronRun()) {
        return new Response(JSON.stringify({ success: true, skipped: true, reason: "cooldown" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      try {
        const { cleanupExpiredChatMessages } = await import("./lib/chat-cleanup");
        const result = await cleanupExpiredChatMessages();
        return new Response(JSON.stringify({ success: true, ...result }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
    }

    // Soft-limit abusive anonymous SSR floods without touching authenticated CRM or asset traffic
    const cookieHeader = request.headers.get("cookie") ?? "";
    const isAuthenticatedCookie = cookieHeader.includes("bt_session=");
    const isStaticAsset =
      url.pathname === "/favicon.png" ||
      url.pathname === "/robots.txt" ||
      url.pathname.startsWith("/assets/");
    if (!isAuthenticatedCookie && !isStaticAsset && !url.pathname.startsWith("/_server")) {
      const ip = extractClientIp(request.headers);
      if (!checkRateLimit(`ssr:${ip}`, 120, 60_000)) {
        return new Response("Too many requests", {
          status: 429,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "retry-after": "60",
          },
        });
      }
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error("[Server Catch-All Error]", error);
      const accept = request.headers.get("accept") ?? "";
      // Only return HTML renderErrorPage for direct browser HTML page loads
      if (accept.includes("text/html") && !url.pathname.startsWith("/_server")) {
        return new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response(
        JSON.stringify({
          error: "Internal server error",
          message: error instanceof Error ? error.message : "Internal server error",
        }),
        {
          status: 500,
          headers: { "content-type": "application/json" },
        },
      );
    }
  },
};
