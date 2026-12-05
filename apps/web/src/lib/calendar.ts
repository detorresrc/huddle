import "server-only";
import { and, asc, eq, gte, isNull, lt, or } from "drizzle-orm";
import { meetingAttendees, meetings, user } from "@huddle/db";
import { db } from "./db";

export type Rsvp = "pending" | "accepted" | "declined" | "tentative";

export interface CalendarItem {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  myStatus: Rsvp | null;
  organizerId: string;
}

/** Scheduled meetings in [from, to) that the user organizes or was invited to. */
export async function listCalendarMeetings(teamId: string, userId: string, from: Date, to: Date): Promise<CalendarItem[]> {
  const rows = await db
    .select({
      id: meetings.id,
      title: meetings.title,
      startsAt: meetings.startsAt,
      endsAt: meetings.endsAt,
      createdBy: meetings.createdBy,
      myStatus: meetingAttendees.status,
    })
    .from(meetings)
    .leftJoin(meetingAttendees, and(eq(meetingAttendees.meetingId, meetings.id), eq(meetingAttendees.userId, userId)))
    .where(
      and(
        eq(meetings.teamId, teamId),
        isNull(meetings.cancelledAt),
        gte(meetings.startsAt, from),
        lt(meetings.startsAt, to),
        or(eq(meetings.createdBy, userId), eq(meetingAttendees.userId, userId)),
      ),
    )
    .orderBy(asc(meetings.startsAt));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    startsAt: r.startsAt!.toISOString(),
    endsAt: (r.endsAt ?? r.startsAt!).toISOString(),
    myStatus: r.myStatus,
    organizerId: r.createdBy,
  }));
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

/** Meetings starting in the next `minutes` whose reminder has not gone out. */
export async function claimDueReminders(minutes: number) {
  const now = new Date();
  const horizon = new Date(now.getTime() + minutes * 60_000);
  // The UPDATE ... RETURNING claims each meeting once, even with several app instances running.
  return db
    .update(meetings)
    .set({ reminderSentAt: now })
    .where(
      and(
        isNull(meetings.reminderSentAt),
        isNull(meetings.cancelledAt),
        gte(meetings.startsAt, now),
        lt(meetings.startsAt, horizon),
      ),
    )
    .returning();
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
  startsAt: Date;
  endsAt: Date;
  joinUrl: string;
  organizerName: string;
  cancelled: boolean;
}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Huddle//Calendar//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${args.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${args.id}@huddle`,
    `DTSTAMP:${toIcsDate(new Date())}`,
    `DTSTART:${toIcsDate(args.startsAt)}`,
    `DTEND:${toIcsDate(args.endsAt)}`,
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

