import "server-only";
import { and, eq } from "drizzle-orm";
import { canAccessChannel, meetingAttendees, meetings, teamMembers, teams } from "@huddle/db";
import { db } from "./db";

/** Returns the meeting (with its team slug) if the user may join it, else null. */
export async function getJoinableMeeting(userId: string, meetingId: string) {
  const [row] = await db
    .select({ meeting: meetings, teamSlug: teams.slug })
    .from(meetings)
    .innerJoin(teams, eq(teams.id, meetings.teamId))
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, meetings.teamId), eq(teamMembers.userId, userId)))
    .where(eq(meetings.id, meetingId))
    .limit(1);
  if (!row) return null;
  if (row.meeting.channelId && !(await canAccessChannel(db, userId, row.meeting.channelId))) return null;
  // Scheduled meetings are invite-only: the organizer and the invited attendees.
  if (row.meeting.startsAt && row.meeting.createdBy !== userId) {
    const [invited] = await db
      .select({ userId: meetingAttendees.userId })
      .from(meetingAttendees)
      .where(and(eq(meetingAttendees.meetingId, meetingId), eq(meetingAttendees.userId, userId)))
      .limit(1);
    if (!invited) return null;
  }
  return row;
}
