import "server-only";
import { and, eq } from "drizzle-orm";
import { canAccessChannel, meetings, teamMembers, teams } from "@huddle/db";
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
  return row;
}
