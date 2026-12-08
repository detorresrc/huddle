/** Turns check results into "went down" and "recovered" events. No I/O, so it can be unit tested. */

export type CheckResult = {
  name: string;
  /** null when the check couldn't run this time (e.g. the web app is down, so the database is unknown). */
  ok: boolean | null;
  detail: string;
};

type CheckState = { status: "ok" | "down" | "unknown"; failures: number; firstFailureAt?: number };

export type AlertEvent =
  | { kind: "down"; name: string; detail: string; since: number }
  | { kind: "recovered"; name: string; detail: string; downForMs: number };

export class Tracker {
  private states = new Map<string, CheckState>();

  /** @param failuresToAlert consecutive failed checks before a problem is reported (filters blips). */
  constructor(private failuresToAlert = 2) {}

  update(results: CheckResult[], now = Date.now()): AlertEvent[] {
    const events: AlertEvent[] = [];
    for (const r of results) {
      if (r.ok === null) continue;
      const s = this.states.get(r.name) ?? { status: "unknown", failures: 0 };
      if (r.ok) {
        if (s.status === "down") {
          events.push({ kind: "recovered", name: r.name, detail: r.detail, downForMs: now - (s.firstFailureAt ?? now) });
        }
        this.states.set(r.name, { status: "ok", failures: 0 });
        continue;
      }
      const failures = s.failures + 1;
      const firstFailureAt = s.firstFailureAt ?? now;
      if (s.status !== "down" && failures >= this.failuresToAlert) {
        events.push({ kind: "down", name: r.name, detail: r.detail, since: firstFailureAt });
        this.states.set(r.name, { status: "down", failures, firstFailureAt });
      } else {
        this.states.set(r.name, { ...s, failures, firstFailureAt });
      }
    }
    return events;
  }

  /** Names of checks currently reported as down. */
  down() {
    return [...this.states].filter(([, s]) => s.status === "down").map(([name]) => name);
  }
}

export function formatDuration(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} hour${hours === 1 ? "" : "s"}${rest ? ` ${rest} minute${rest === 1 ? "" : "s"}` : ""}`;
}

/** Percent of the disk that is free, from a statfs result. */
export function freePercent(stats: { bavail: number | bigint; blocks: number | bigint }) {
  const blocks = Number(stats.blocks);
  return blocks > 0 ? (Number(stats.bavail) / blocks) * 100 : 100;
}
