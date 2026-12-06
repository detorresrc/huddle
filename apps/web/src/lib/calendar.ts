import "server-only";
import { and, asc, eq, gte, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { meetingAttendees, meetings, user, type Meeting } from "@huddle/db";
import { db } from "./db";
import { durationMs, icsRecurrenceLines, isOccurrence, nextOccurrence, occurrencesBetween, type Series } from "./recurrence";

export type Rsvp = "pending" | "accepted" | "declined" | "tentative";

export interface CalendarItem {
  /** Unique per occurrence: `${meetingId}:${occurrenceISO}`. */
  key: string;
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  myStatus: Rsvp | null;
  organizerId: string;
  recurring: boolean;
}

export const toSeries = (m: Meeting): Series => ({
  startsAt: m.startsAt!,
  endsAt: m.endsAt,
  recurrence: m.recurrence,
  recurrenceUntil: m.recurrenceUntil,
  timeZone: m.timeZone,
  skippedOccurrences: m.skippedOccurrences,
});

/**
 * The occurrence a detail page should show: the one in `?at=` if it is real, otherwise the
 * current or next one, otherwise (series over) the first.
 */
export function shownOccurrence(m: Meeting, at?: string): Date {
  if (!m.recurrence) return m.startsAt!;
  const series = toSeries(m);
  const requested = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  if (requested && isOccurrence(series, requested)) return requested;
  return nextOccurrence(series, new Date(Date.now() - durationMs(series))) ?? m.startsAt!;
}

/** Occurrences in [from, to) of scheduled meetings the user organizes or was invited to. */
export async function listCalendarMeetings(teamId: string, userId: string, from: Date, to: Date): Promise<CalendarItem[]> {
  const rows = await db
    .select({ meeting: meetings, myStatus: meetingAttendees.status })
    .from(meetings)
    .leftJoin(meetingAttendees, and(eq(meetingAttendees.meetingId, meetings.id), eq(meetingAttendees.userId, userId)))
    .where(
      and(
        eq(meetings.teamId, teamId),
        isNull(meetings.cancelledAt),
        isNotNull(meetings.startsAt),
        or(eq(meetings.createdBy, userId), eq(meetingAttendees.userId, userId)),
        or(
          // one-off meetings inside the window
          and(isNull(meetings.recurrence), gte(meetings.startsAt, from), lt(meetings.startsAt, to)),
          // series that have started before the window ends and haven't finished before it begins
          and(isNotNull(meetings.recurrence), lt(meetings.startsAt, to), or(isNull(meetings.recurrenceUntil), gte(meetings.recurrenceUntil, from))),
        ),
      ),
    );

  const items: CalendarItem[] = [];
  for (const { meeting: m, myStatus } of rows) {
    const series = toSeries(m);
    const length = durationMs(series);
    for (const occ of occurrencesBetween(series, from, to)) {
      items.push({
        key: `${m.id}:${occ.toISOString()}`,
        id: m.id,
        title: m.title,
        startsAt: occ.toISOString(),
        endsAt: new Date(occ.getTime() + length).toISOString(),
        myStatus,
        organizerId: m.createdBy,
        recurring: !!m.recurrence,
      });
    }
  }
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** The window shown by the calendar page: 90 days back to one year ahead. */
export function listCalendarWindow(teamId: string, userId: string) {
  const now = Date.now();
  const day = 24 * 60 * 60_000;
  return listCalendarMeetings(teamId, userId, new Date(now - 90 * day), new Date(now + 365 * day));
}

export async function getMeetingDetail(meetingId: string, userId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
  if (!meeting || !meeting.startsAt) return null;

  const attendees = await db
    .select({ id: user.id, name: user.name, status: meetingAttendees.status })
    .from(meetingAttendees)
    .innerJoin(user, eq(user.id, meetingAttendees.userId))
    .where(eq(meetingAttendees.meetingId, meetingId))
    .orderBy(asc(user.name));
  if (meeting.createdBy !== userId && !attendees.some((a) => a.id === userId)) return null;

  const [organizer] = await db.select({ name: user.name }).from(user).where(eq(user.id, meeting.createdBy)).limit(1);
  return { meeting, attendees, organizerName: organizer?.name ?? "Unknown" };
}

/**
 * Claims the meetings whose next occurrence starts within `minutes`, once per occurrence.
 * The conditional UPDATE makes this safe with several app instances running.
 */
export async function claimDueReminders(minutes: number) {
  const now = new Date();
  const horizon = new Date(now.getTime() + minutes * 60_000);
  const candidates = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        isNotNull(meetings.startsAt),
        or(
          and(isNull(meetings.recurrence), gte(meetings.startsAt, now), lt(meetings.startsAt, horizon)),
          and(isNotNull(meetings.recurrence), lt(meetings.startsAt, horizon), or(isNull(meetings.recurrenceUntil), gte(meetings.recurrenceUntil, now))),
        ),
      ),
    );

  const claimed: { meeting: Meeting; occurrence: Date }[] = [];
  for (const m of candidates) {
    const occ = nextOccurrence(toSeries(m), now);
    if (!occ || occ >= horizon) continue;
    const [row] = await db
      .update(meetings)
      .set({ reminderSentFor: occ, reminderSentAt: now })
      .where(and(eq(meetings.id, m.id), sql`${meetings.reminderSentFor} is distinct from ${occ.toISOString()}::timestamptz`))
      .returning();
    if (row) claimed.push({ meeting: row, occurrence: occ });
  }
  return claimed;
}

export const toIcsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);

/** Folds long lines at 75 octets as RFC 5545 requires (approximated by characters). */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

export function buildIcs(args: {
  id: string;
  title: string;
  description: string | null;
  series: Series;
  joinUrl: string;
  organizerName: string;
  cancelled: boolean;
}) {
  const { series } = args;
  const rec = icsRecurrenceLines(series);
  const start = rec.dtstart || `DTSTART:${toIcsDate(series.startsAt)}`;
  const end = rec.dtend || `DTEND:${toIcsDate(new Date(series.startsAt.getTime() + durationMs(series)))}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Huddle//Calendar//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${args.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${args.id}@huddle`,
    `DTSTAMP:${toIcsDate(new Date())}`,
    start,
    end,
    ...rec.extra,
    `SUMMARY:${icsEscape(args.title)}`,
    `DESCRIPTION:${icsEscape([args.description, `Join: ${args.joinUrl}`].filter(Boolean).join("\n\n"))}`,
    `URL:${args.joinUrl}`,
    `ORGANIZER;CN=${icsEscape(args.organizerName)}:mailto:noreply@huddle.invalid`,
    `STATUS:${args.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
