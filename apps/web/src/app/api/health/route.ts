import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { recentErrors } from "@/lib/error-log";

export const dynamic = "force-dynamic";

type Status = "ok" | "down";

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

async function check(work: () => Promise<unknown>): Promise<Status> {
  try {
    await within(3000, work());
    return "ok";
  } catch {
    return "down";
  }
}

async function reachable(url: string) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** The internal shared secret, compared in constant time. */
function isInternal(request: Request) {
  const secret = process.env.REALTIME_INTERNAL_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Health check for uptime monitors: 200 when the database, realtime gateway and LiveKit all
 * answer, 503 otherwise. Requests with the internal secret (the monitor container) also get
 * recent server error counts.
 */
export async function GET(request: Request) {
  const realtimeUrl = process.env.REALTIME_INTERNAL_URL ?? `http://localhost:${process.env.REALTIME_PORT ?? 4001}`;
  const livekitUrl = (process.env.LIVEKIT_API_URL ?? process.env.LIVEKIT_PUBLIC_URL ?? "").replace(/^ws/, "http");

  const [database, realtime, livekit] = await Promise.all([
    check(() => db.execute(sql`select 1`)),
    check(() => reachable(`${realtimeUrl}/health`)),
    livekitUrl ? check(() => reachable(livekitUrl)) : Promise.resolve<Status>("down"),
  ]);
  const checks = { database, realtime, livekit };
  const ok = Object.values(checks).every((s) => s === "ok");

  return Response.json(
    { status: ok ? "ok" : "degraded", checks, ...(isInternal(request) ? { errors: recentErrors() } : {}) },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
