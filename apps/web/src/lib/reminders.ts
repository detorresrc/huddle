import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { meetingAttendees, teams } from "@huddle/db";
import { claimDueReminders } from "./calendar";
import { db } from "./db";
import { addActivity } from "./notify";
import { sendPush } from "./push";

export const REMINDER_MINUTES = 10;

/** Notifies attendees (and the organizer) of meetings that start within the next 10 minutes. */
export async function runReminders() {
  const due = await claimDueReminders(REMINDER_MINUTES);
  for (const { meeting: m, occurrence } of due) {
    try {
      const [team] = await db.select({ slug: teams.slug }).from(teams).where(eq(teams.id, m.teamId)).limit(1);
      const attendees = await db
        .select({ userId: meetingAttendees.userId })
        .from(meetingAttendees)
        .where(and(eq(meetingAttendees.meetingId, m.id), ne(meetingAttendees.status, "declined")));
      const recipients = [...new Set([m.createdBy, ...attendees.map((a) => a.userId)])];
      const data = {
        teamId: m.teamId,
        teamSlug: team.slug,
        meetingId: m.id,
        title: m.title,
        startsAt: occurrence.toISOString(),
        authorName: "Reminder",
        preview: `${m.title} starts soon`,
      };
      for (const id of recipients) await addActivity(id, "meeting_starting", data);
      await sendPush(recipients, {
        title: `Starting soon: ${m.title}`,
        body: "Your meeting starts in a few minutes. Tap to join.",
        url: `/m/${m.id}`,
        tag: `meeting-${m.id}`,
      });
    } catch (err) {
      console.error("reminder failed", m.id, err);
    }
  }
  return due.length;
}

