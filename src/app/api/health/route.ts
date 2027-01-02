import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const DB_PROBE_TIMEOUT_MS = 5_000;
const DB_PROBE_MAX_ATTEMPTS = 2;
const DB_PROBE_RETRY_DELAY_MS = 200;

async function pingDatabaseOnce(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Database probe timed out.")),
          DB_PROBE_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function checkDatabaseReadiness(): Promise<{
  ok: boolean;
  latencyMs: number;
  attempts: number;
}> {
  const started = Date.now();
  for (let attempt = 1; attempt <= DB_PROBE_MAX_ATTEMPTS; attempt += 1) {
    try {
      await pingDatabaseOnce();
      return { ok: true, latencyMs: Date.now() - started, attempts: attempt };
    } catch {
      if (attempt < DB_PROBE_MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, DB_PROBE_RETRY_DELAY_MS));
      }
    }
  }
  return {
    ok: false,
    latencyMs: Date.now() - started,
    attempts: DB_PROBE_MAX_ATTEMPTS,
  };
}

/**
 * Health & readiness endpoint.
 * - `GET /api/health?probe=live` -> fast process liveness probe (no DB call)
 * - `GET /api/health`            -> full readiness probe including DB ping
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const probe = url.searchParams.get("probe");
  const timestamp = new Date().toISOString();
  const uptimeSeconds = Math.floor(process.uptime());

  if (probe === "live") {
    return NextResponse.json(
      {
        status: "ok",
        alive: true,
        initialized: true,
        timestamp,
        uptimeSeconds,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const db = await checkDatabaseReadiness();
  const ready = db.ok;

  return NextResponse.json(
    {
      status: ready ? "ok" : "degraded",
      alive: true,
      initialized: true,
      database: db.ok ? "ok" : "unavailable",
      databaseLatencyMs: db.latencyMs,
      ready,
      timestamp,
      uptimeSeconds,
    },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
