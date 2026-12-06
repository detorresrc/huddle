import "server-only";
import { eq, inArray } from "drizzle-orm";
import { meetings, user } from "@huddle/db";
import { buildIcs } from "./calendar";
import { db } from "./db";
import { appUrl, sendMail, simpleEmail } from "./mailer";

type Change = "meeting_invite" | "meeting_updated" | "meeting_cancelled";

/** "Monday, 7 December 2026, 10:00 – 11:00 UTC". Emails can't know the reader's zone, so times are in UTC. */
function whenText(start: Date, end: Date) {
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(start);
  const t = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "UTC" }).format(d);
  return `${day}, ${t(start)} – ${t(end)} UTC`;
}

/**
 * Emails each recipient separately (so addresses aren't shared) with the meeting as an .ics attachment.
 * Calendar apps add, update or remove the event when the attachment is opened.
 */
export async function emailMeetingChange(meetingId: string, recipientIds: string[], change: Change, organizerName: string, teamSlug: string) {
  if (recipientIds.length === 0) return;
  const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
  if (!m?.startsAt) return;
  const people = await db.select({ email: user.email, name: user.name }).from(user).where(inArray(user.id, recipientIds));

  const end = m.endsAt ?? new Date(m.startsAt.getTime() + 60 * 60_000);
  const joinUrl = `${appUrl()}/m/${m.id}`;
  const ics = buildIcs({
    id: m.id,
    title: m.title,
    description: m.description,
    startsAt: m.startsAt,
    endsAt: end,
    joinUrl,
    organizerName,
    cancelled: change === "meeting_cancelled",
  });

  const subject = {
    meeting_invite: `Invitation: ${m.title}`,
    meeting_updated: `Updated: ${m.title}`,
    meeting_cancelled: `Cancelled: ${m.title}`,
  }[change];
  const intro = {
    meeting_invite: `${organizerName} invited you to a meeting.`,
    meeting_updated: `${organizerName} changed this meeting. Please check the new details and answer again.`,
    meeting_cancelled: `${organizerName} cancelled this meeting.`,
  }[change];

  const lines = [intro, `${m.title}`, whenText(m.startsAt, end), ...(m.description ? [m.description] : [])];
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
