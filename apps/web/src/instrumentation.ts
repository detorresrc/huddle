/**
 * Runs once when the Next.js server starts. Starts the meeting-reminder and mention-email loop on the
 * Node.js server (not in the edge runtime and not during builds).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { runReminders } = await import("./lib/reminders");
  const { runMentionEmails } = await import("./lib/mention-emails");

  const tick = () => {
    runReminders().catch((err) => console.error("reminder loop error", err));
    runMentionEmails().catch((err) => console.error("mention email loop error", err));
  };
  // First check shortly after boot, then every 30 seconds. Claiming is atomic in the database,
  // so running several app instances will not send duplicates.
  setTimeout(tick, 5_000);
  setInterval(tick, 30_000).unref();
}
