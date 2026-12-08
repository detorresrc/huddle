/**
 * Monitor: checks the Huddle services every minute and emails ALERT_EMAIL when something goes
 * down or comes back. Runs as its own container, so it can still report when the web app is down.
 *
 * Checks: web app (and, through its health check, the database), realtime gateway, LiveKit,
 * a burst of server errors, and free disk space on the mounted volumes.
 *
 *   node_modules/.bin/tsx apps/monitor/src/index.ts               run
 *   node_modules/.bin/tsx apps/monitor/src/index.ts --test-email  send one test email and exit
 */
import { statfs } from "node:fs/promises";
import nodemailer from "nodemailer";
import { formatDuration, freePercent, Tracker, type AlertEvent, type CheckResult } from "./state";

const env = (name: string, fallback = "") => process.env[name]?.trim() || fallback;
const num = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n > 0 ? n : fallback;
};

const config = {
  webUrl: env("MONITOR_WEB_URL", "http://localhost:3000"),
  realtimeUrl: env("MONITOR_REALTIME_URL", "http://localhost:4001"),
  livekitUrl: env("MONITOR_LIVEKIT_URL", "http://localhost:7880"),
  secret: env("REALTIME_INTERNAL_SECRET"),
  alertTo: env("ALERT_EMAIL"),
  site: env("DOMAIN") ? `https://${env("DOMAIN")}` : env("MONITOR_WEB_URL", "http://localhost:3000"),
  intervalMs: num("MONITOR_INTERVAL_SECONDS", 60) * 1000,
  startDelayMs: (process.env.MONITOR_START_DELAY_SECONDS !== undefined ? Math.max(0, Number(process.env.MONITOR_START_DELAY_SECONDS) || 0) : 20) * 1000,
  errorThreshold: num("ERROR_ALERT_THRESHOLD", 10),
  diskMinFree: num("DISK_MIN_FREE_PERCENT", 10),
  // "label=/path,label=/path": volumes mounted into this container to watch for free space.
  disks: env("MONITOR_DISKS")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [label, path] = s.includes("=") ? s.split("=", 2) : [s, s];
      return { label, path };
    }),
  // Optional dead man's switch (e.g. Healthchecks.io): pinged every round, so an outside service
  // notices if this whole server, or the monitor, stops.
  heartbeatUrl: env("HEARTBEAT_URL"),
};

const transport = env("SMTP_HOST")
  ? nodemailer.createTransport({
      host: env("SMTP_HOST"),
      port: num("SMTP_PORT", 587),
      secure: env("SMTP_SECURE") === "true",
      auth: env("SMTP_USER") ? { user: env("SMTP_USER"), pass: env("SMTP_PASS") } : undefined,
    })
  : null;
const from = env("MAIL_FROM", `Huddle monitor <no-reply@${env("DOMAIN", "localhost")}>`);

const log = (level: "info" | "warn" | "error", message: string, extra: Record<string, unknown> = {}) =>
  console[level === "info" ? "log" : level](JSON.stringify({ level, time: new Date().toISOString(), message, ...extra }));

async function get(url: string, headers: Record<string, string> = {}) {
  return fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(10_000) });
}

const reason = (err: unknown) => (err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err));

async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  // Web app, plus what its health check sees.
  try {
    const res = await get(`${config.webUrl}/api/health`, config.secret ? { authorization: `Bearer ${config.secret}` } : {});
    // 200 and 503 both carry a JSON report; anything else means the web app itself is broken.
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) throw new Error(`health check answered HTTP ${res.status}`);
    const body = (await res.json()) as {
      checks?: Record<string, string>;
      errors?: { count: number; windowMinutes: number; last: { where: string; message: string } | null };
    };
    results.push({ name: "web", ok: true, detail: "answering" });
    const db = body.checks?.database;
    results.push({ name: "database", ok: db ? db === "ok" : null, detail: db === "ok" ? "answering" : "the web app can't reach the database" });
    if (body.errors) {
      const e = body.errors;
      results.push({
        name: "server errors",
        ok: e.count < config.errorThreshold,
        detail:
          e.count < config.errorThreshold
            ? `${e.count} server errors in the last ${e.windowMinutes} minutes`
            : `${e.count} server errors in the last ${e.windowMinutes} minutes. Latest: ${e.last ? `${e.last.where}: ${e.last.message}` : "unknown"}`,
      });
    }
  } catch (err) {
    results.push({ name: "web", ok: false, detail: `no answer from the web app (${reason(err)})` });
    results.push({ name: "database", ok: null, detail: "unknown while the web app is down" });
  }

  for (const [name, url] of [
    ["realtime", `${config.realtimeUrl}/health`],
    ["livekit", config.livekitUrl],
  ] as const) {
    try {
      const res = await get(url);
      results.push({ name, ok: res.ok, detail: res.ok ? "answering" : `answered HTTP ${res.status}` });
    } catch (err) {
      results.push({ name, ok: false, detail: `no answer (${reason(err)})` });
    }
  }

  for (const disk of config.disks) {
    try {
      const stats = await statfs(disk.path);
      const free = freePercent(stats);
      const freeGb = (Number(stats.bavail) * Number(stats.bsize)) / 1024 ** 3;
      results.push({
        name: `disk (${disk.label})`,
        ok: free >= config.diskMinFree,
        detail: `${free.toFixed(1)}% free (${freeGb.toFixed(1)} GB)`,
      });
    } catch (err) {
      results.push({ name: `disk (${disk.label})`, ok: null, detail: `can't read ${disk.path} (${reason(err)})` });
    }
  }
  return results;
}

const SERVICE_FOR: Record<string, string> = { web: "web", database: "postgres", realtime: "realtime", livekit: "livekit", "server errors": "web" };

function alertEmail(events: AlertEvent[]) {
  const problems = events.filter((e) => e.kind === "down");
  const fixed = events.filter((e) => e.kind === "recovered");
  const subject = problems.length
    ? `[Huddle] Problem: ${problems.map((e) => e.name).join(", ")}`
    : `[Huddle] Recovered: ${fixed.map((e) => e.name).join(", ")}`;
  const lines = [
    ...problems.map((e) => {
      const service = SERVICE_FOR[e.name];
      return `PROBLEM  ${e.name}: ${e.detail}${service ? `\n         Logs: docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env logs --since 30m ${service}` : ""}`;
    }),
    ...fixed.map((e) => `OK       ${e.name} is back after ${formatDuration(e.downForMs)}: ${e.detail}`),
  ];
  const text = [`Huddle at ${config.site}`, "", ...lines, "", `Checked at ${new Date().toISOString()}. You'll get another email when this changes.`].join("\n");
  return { subject, text };
}

async function send(subject: string, text: string) {
  if (!transport || !config.alertTo) {
    log("warn", "alert not emailed (set ALERT_EMAIL and SMTP_HOST)", { subject });
    return false;
  }
  try {
    await transport.sendMail({ from, to: config.alertTo, subject, text });
    return true;
  } catch (err) {
    log("error", "alert email failed", { subject, error: reason(err) });
    return false;
  }
}

async function heartbeat(allOk: boolean) {
  if (!config.heartbeatUrl) return;
  try {
    await get(allOk ? config.heartbeatUrl : `${config.heartbeatUrl.replace(/\/$/, "")}/fail`);
  } catch (err) {
    log("warn", "heartbeat ping failed", { error: reason(err) });
  }
}

async function main() {
  if (process.argv.includes("--test-email")) {
    const ok = await send("[Huddle] Test alert", `This is a test from the Huddle monitor at ${config.site}. Alerts will arrive like this.`);
    log(ok ? "info" : "error", ok ? `test email sent to ${config.alertTo}` : "test email was not sent");
    process.exit(ok ? 0 : 1);
  }

  if (!config.alertTo || !transport) log("warn", "ALERT_EMAIL or SMTP_HOST is not set: problems are only logged");
  log("info", "monitor started", { intervalSeconds: config.intervalMs / 1000, disks: config.disks.map((d) => d.label) });

  const tracker = new Tracker(2);
  const round = async () => {
    try {
      const results = await runChecks();
      const events = tracker.update(results);
      for (const e of events) log(e.kind === "down" ? "error" : "info", `${e.kind === "down" ? "problem" : "recovered"}: ${e.name}`, { detail: e.detail });
      if (events.length) {
        const { subject, text } = alertEmail(events);
        await send(subject, text);
      }
      await heartbeat(tracker.down().length === 0 && results.every((r) => r.ok !== false));
    } catch (err) {
      log("error", "monitor round failed", { error: reason(err) });
    }
  };

  // Give the other services a moment to start after a deploy.
  setTimeout(() => {
    void round();
    setInterval(() => void round(), config.intervalMs);
  }, config.startDelayMs);
}

void main();
