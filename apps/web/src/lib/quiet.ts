import { DateTime, IANAZone } from "luxon";

/** Notification settings that decide whether to stay quiet. Times are minutes after midnight. */
export type QuietPrefs = {
  /** The chosen availability; "dnd" (Do not disturb) holds notifications until `availabilityUntil`. */
  availability: string | null;
  availabilityUntil: Date | null;
  quietStart: number | null;
  quietEnd: number | null;
  timeZone: string | null;
};

/** True while quiet hours are on in the person's own time zone. Overnight ranges (22:00–07:00) work. */
export function inQuietHours(p: Pick<QuietPrefs, "quietStart" | "quietEnd" | "timeZone">, now: Date) {
  if (p.quietStart == null || p.quietEnd == null || p.quietStart === p.quietEnd) return false;
  const zone = p.timeZone && IANAZone.isValidZone(p.timeZone) ? p.timeZone : "UTC";
  const local = DateTime.fromJSDate(now, { zone });
  const minute = local.hour * 60 + local.minute;
  return p.quietStart < p.quietEnd
    ? minute >= p.quietStart && minute < p.quietEnd
    : minute >= p.quietStart || minute < p.quietEnd;
}

/** True while the person is on Do not disturb. */
export function inDoNotDisturb(p: Pick<QuietPrefs, "availability" | "availabilityUntil">, now: Date) {
  return p.availability === "dnd" && (!p.availabilityUntil || p.availabilityUntil > now);
}

/** No push notifications: Do not disturb is on, or it's quiet hours. */
export function shouldHoldPush(p: QuietPrefs, now: Date) {
  return inDoNotDisturb(p, now) || inQuietHours(p, now);
}

/** "22:30" → 1350. Returns null for anything else. */
export function parseClock(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const formatClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
