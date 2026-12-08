/**
 * Server error log: one JSON line per error on stderr (read with `docker compose logs web`),
 * plus a short in-memory history the health check reports to the monitor.
 *
 * Kept on globalThis because Next.js bundles instrumentation and route handlers separately,
 * so a module-level variable would not be shared between them.
 */

type ErrorEntry = { at: number; message: string; where: string };

const WINDOW_MS = 15 * 60_000;
const MAX_KEPT = 500;

const store = ((globalThis as { __huddleErrors?: ErrorEntry[] }).__huddleErrors ??= []);

function describe(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error) };
  const cause = error.cause instanceof Error ? error.cause.message : undefined;
  // Database errors start with the whole SQL statement; the cause says what actually went wrong.
  const message = error.message.startsWith("Failed query:")
    ? `Database query failed${cause ? `: ${cause}` : ""}`
    : `${error.message.split("\n")[0]}${cause ? ` (${cause})` : ""}`;
  return { message, detail: error.message, stack: error.stack, digest: (error as { digest?: string }).digest };
}

/** Logs a server error and counts it for alerts. `where` says what failed, e.g. "GET /t/[slug]". */
export function recordError(error: unknown, where: string, extra: Record<string, unknown> = {}) {
  const info = describe(error);
  // Not-found and redirect "errors" are how Next.js signals those responses; they are not failures.
  if (info.digest?.startsWith("NEXT_NOT_FOUND") || info.digest?.startsWith("NEXT_REDIRECT") || info.digest?.startsWith("NEXT_HTTP_ERROR")) return;
  console.error(JSON.stringify({ level: "error", time: new Date().toISOString(), where, ...extra, ...info }));
  store.push({ at: Date.now(), message: info.message.slice(0, 300), where });
  if (store.length > MAX_KEPT) store.splice(0, store.length - MAX_KEPT);
}

/** Errors in the last 15 minutes, and the most recent one. */
export function recentErrors(now = Date.now()) {
  const recent = store.filter((e) => now - e.at < WINDOW_MS);
  const last = recent[recent.length - 1];
  return {
    windowMinutes: WINDOW_MS / 60_000,
    count: recent.length,
    last: last ? { at: new Date(last.at).toISOString(), message: last.message, where: last.where } : null,
  };
}
