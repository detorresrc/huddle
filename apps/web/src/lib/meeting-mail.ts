import "server-only";
import { eq, inArray } from "drizzle-orm";
import { meetings, user } from "@huddle/db";
import { buildIcs, toSeries } from "./calendar";
import { durationMs, nextOccurrence, RECURRENCE_LABELS } from "./recurrence";
import { db } from "./db";
import { appUrl, sendMail, simpleEmail } from "./mailer";

type Change = "meeting_invite" | "meeting_updated" | "meeting_cancelled";

/** "Monday, 7 December 2026, 10:00 – 11:00 UTC". Emails can't know the reader's zone, so times are in UTC. */
function whenText(start: Date, end: Date) {
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(start);
  const t = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "UTC" }).format(d);
  return `${day}, ${t(start)} – ${t(end)} UTC`;
}

/** "Monday, 7 December 2026" (UTC). */
const dayText = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(d);

/**
 * Emails each recipient separately (so addresses aren't shared) with the meeting as an .ics attachment.
 * Calendar apps add, update or remove the event when the attachment is opened.
 */
export async function emailMeetingChange(
  meetingId: string,
  recipientIds: string[],
  change: Change,
  organizerName: string,
  teamSlug: string,
  /** Set when a single occurrence was cancelled; the email then sends the updated series. */
  cancelledOccurrence?: Date,
) {
  if (recipientIds.length === 0) return;
  const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
  if (!m?.startsAt) return;
  const people = await db.select({ email: user.email, name: user.name }).from(user).where(inArray(user.id, recipientIds));

  const series = toSeries(m);
  // For a series, describe the next upcoming occurrence.
  const shownStart = (m.recurrence && nextOccurrence(series, new Date())) || m.startsAt;
  const end = new Date(shownStart.getTime() + durationMs(series));
  const joinUrl = `${appUrl()}/m/${m.id}`;
  const ics = buildIcs({
    id: m.id,
    title: m.title,
    description: m.description,
    series,
    joinUrl,
    organizerName,
    cancelled: change === "meeting_cancelled",
  });

  const subjects = {
    meeting_invite: `Invitation: ${m.title}`,
    meeting_updated: `Updated: ${m.title}`,
    meeting_cancelled: `Cancelled: ${m.title}`,
  };
  const intros = {
    meeting_invite: `${organizerName} invited you to a meeting.`,
    meeting_updated: `${organizerName} changed this meeting. Please check the new details and answer again.`,
    meeting_cancelled: `${organizerName} cancelled this meeting.`,
  };
  const subject = cancelledOccurrence ? `Cancelled on ${dayText(cancelledOccurrence)}: ${m.title}` : subjects[change];
  const intro = cancelledOccurrence
    ? `${organizerName} cancelled the meeting on ${whenText(cancelledOccurrence, new Date(cancelledOccurrence.getTime() + durationMs(series)))}. The rest of the series is unchanged.`
    : intros[change];

  const repeat = m.recurrence ? [`Repeats: ${RECURRENCE_LABELS[m.recurrence].toLowerCase()} (next: ${whenText(shownStart, end)})`] : [whenText(shownStart, end)];
  const lines = [intro, `${m.title}`, ...repeat, ...(m.description ? [m.description] : [])];
  const button =
    change === "meeting_cancelled"
      ? { buttonLabel: "Open the calendar", buttonUrl: `${appUrl()}/t/${teamSlug}/calendar` }
      : { buttonLabel: "View and respond", buttonUrl: `${appUrl()}/t/${teamSlug}/calendar/${m.id}` };

  for (const p of people) {
    const { text, html } = simpleEmail({
      heading: subject,
      lines: [`Hi ${p.name},`, ...lines],
      ...button,
      footer: change === "meeting_cancelled" ? undefined : `Join link: ${joinUrl}`,
    });
    await sendMail({
      to: p.email,
      subject,
      text,
      html,
      attachments: [{ filename: "meeting.ics", content: ics, contentType: "text/calendar; charset=utf-8" }],
    });
  }
}
