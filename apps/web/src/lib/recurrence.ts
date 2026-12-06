import { DateTime, IANAZone } from "luxon";

export const RECURRENCES = ["daily", "weekdays", "weekly", "biweekly", "monthly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  daily: "Every day",
  weekdays: "Every weekday (Mon–Fri)",
  weekly: "Every week",
  biweekly: "Every 2 weeks",
  monthly: "Every month",
};

export interface Series {
  startsAt: Date;
  endsAt: Date | null;
  recurrence: Recurrence | null;
  recurrenceUntil: Date | null;
  timeZone: string;
  skippedOccurrences: string[];
}

/** Safety cap on how many occurrences one expansion may produce. */
const MAX_OCCURRENCES = 1000;

export const isValidZone = (zone: string) => IANAZone.isValidZone(zone);

/** The n-th occurrence's start in the series' own zone, keeping the local clock time. */
function nth(base: DateTime, rule: Recurrence, n: number): DateTime {
  switch (rule) {
    case "daily":
      return base.plus({ days: n });
    case "weekly":
      return base.plus({ weeks: n });
    case "biweekly":
      return base.plus({ weeks: 2 * n });
    case "monthly":
      return base.plus({ months: n });
    case "weekdays": {
      // n counts weekdays. The series always starts on a weekday (enforced when saving).
      const weeks = Math.floor(n / 5);
      let d = base.plus({ weeks });
      let left = n % 5;
      while (left > 0) {
        d = d.plus({ days: 1 });
        if (d.weekday <= 5) left--;
      }
      return d;
    }
  }
}

/** Index of an occurrence at or just before `t`, so expansion can skip ahead instead of walking from the start. */
function startIndex(base: DateTime, rule: Recurrence, t: DateTime): number {
  if (t <= base) return 0;
  const days = t.diff(base, "days").days;
  const approx = {
    daily: days,
    weekdays: (days / 7) * 5,
    weekly: days / 7,
    biweekly: days / 14,
    monthly: t.diff(base, "months").months,
  }[rule];
  return Math.max(0, Math.floor(approx) - 2);
}

/** Start times of the occurrences that begin in [from, to), skipping cancelled ones. */
export function occurrencesBetween(s: Series, from: Date, to: Date): Date[] {
  const skipped = new Set(s.skippedOccurrences);
  if (!s.recurrence) {
    const t = s.startsAt.getTime();
    return t >= from.getTime() && t < to.getTime() && !skipped.has(s.startsAt.toISOString()) ? [s.startsAt] : [];
  }
  const base = DateTime.fromJSDate(s.startsAt, { zone: s.timeZone });
  const fromDt = DateTime.fromJSDate(from);
  const out: Date[] = [];
  for (let n = startIndex(base, s.recurrence, fromDt), guard = 0; guard < MAX_OCCURRENCES * 3; n++, guard++) {
    const occ = nth(base, s.recurrence, n).toJSDate();
    if (occ >= to || (s.recurrenceUntil && occ > s.recurrenceUntil)) break;
    if (occ >= from && !skipped.has(occ.toISOString())) {
      out.push(occ);
      if (out.length >= MAX_OCCURRENCES) break;
    }
  }
  return out;
}

/** The first occurrence that starts at or after `after`, or null if the series is over. */
export function nextOccurrence(s: Series, after: Date): Date | null {
  const horizon = new Date(after.getTime() + 400 * 24 * 60 * 60_000);
  return occurrencesBetween(s, after, horizon)[0] ?? null;
}

/** True if `at` is a real (not cancelled) occurrence of the series. */
export function isOccurrence(s: Series, at: Date): boolean {
  return occurrencesBetween(s, at, new Date(at.getTime() + 1)).some((d) => d.getTime() === at.getTime());
}

export const durationMs = (s: Pick<Series, "startsAt" | "endsAt">) =>
  s.endsAt ? s.endsAt.getTime() - s.startsAt.getTime() : 60 * 60_000;

/** End of the given calendar day (YYYY-MM-DD) in `zone`, used as the inclusive "until" of a series. */
export function endOfDayIn(dateStr: string, zone: string): Date | null {
  const d = DateTime.fromISO(dateStr, { zone });
  return d.isValid ? d.endOf("day").toJSDate() : null;
}

/** The "until" date as YYYY-MM-DD in the series' zone, for prefilling the edit form. */
export function untilDateString(until: Date | null, zone: string) {
  return until ? (DateTime.fromJSDate(until, { zone }).toISODate() ?? "") : "";
}

/** iCalendar lines for the repeat rule, with local times so calendar apps keep the clock time across DST. */
export function icsRecurrenceLines(s: Series): { dtstart: string; dtend: string; extra: string[] } {
  const local = (d: Date) => DateTime.fromJSDate(d, { zone: s.timeZone }).toFormat("yyyyMMdd'T'HHmmss");
  const end = new Date(s.startsAt.getTime() + durationMs(s));
  if (!s.recurrence) return { dtstart: "", dtend: "", extra: [] };
  const rule = {
    daily: "FREQ=DAILY",
    weekdays: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    weekly: "FREQ=WEEKLY",
    biweekly: "FREQ=WEEKLY;INTERVAL=2",
    monthly: "FREQ=MONTHLY",
  }[s.recurrence];
  const until = s.recurrenceUntil ? `;UNTIL=${DateTime.fromJSDate(s.recurrenceUntil).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")}` : "";
  const extra = [`RRULE:${rule}${until}`];
  if (s.skippedOccurrences.length) {
    extra.push(`EXDATE;TZID=${s.timeZone}:${s.skippedOccurrences.map((iso) => local(new Date(iso))).join(",")}`);
  }
  return { dtstart: `DTSTART;TZID=${s.timeZone}:${local(s.startsAt)}`, dtend: `DTEND;TZID=${s.timeZone}:${local(end)}`, extra };
}
