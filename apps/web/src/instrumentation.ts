/**
 * Runs once when the Next.js server starts. Starts the meeting-reminder and mention-email loop on the
 * Node.js server (not in the edge runtime and not during builds).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { runReminders } = await import("./lib/reminders");
  const { runMentionEmails } = await import("./lib/mention-emails");
  const { runMessageReminders } = await import("./lib/message-reminders");

  const { recordError } = await import("./lib/error-log");

  const tick = () => {
    runReminders().catch((err) => recordError(err, "reminder loop"));
    runMentionEmails().catch((err) => recordError(err, "mention email loop"));
    runMessageReminders().catch((err) => recordError(err, "message reminder loop"));
  };
  // First check shortly after boot, then every 30 seconds. Claiming is atomic in the database,
  // so running several app instances will not send duplicates.
  setTimeout(tick, 5_000);
  setInterval(tick, 30_000).unref();
}

/** Called by Next.js for errors thrown while rendering pages, in route handlers and in server actions. */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("./lib/error-log");
  // The path can carry ids and query strings; the route pattern is enough to find the code.
  recordError(error, `${request.method} ${context.routePath}`, { routeType: context.routeType });
}
