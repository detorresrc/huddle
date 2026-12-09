import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { channels, messages, reminders, teamMembers } from "@huddle/db";
import { db } from "./db";

export const MAX_REMINDERS = 100;

/** The person's upcoming reminders in a team, soonest first. */
export async function upcomingReminders(teamId: string, userId: string) {
  return db
    .select({ id: reminders.id, remindAt: reminders.remindAt, messageId: messages.id, channelId: messages.channelId, body: messages.body })
    .from(reminders)
    .innerJoin(messages, eq(messages.id, reminders.messageId))
    .innerJoin(channels, and(eq(channels.id, messages.channelId), eq(channels.teamId, teamId)))
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, channels.teamId), eq(teamMembers.userId, userId)))
    .where(and(eq(reminders.userId, userId), isNull(reminders.sentAt), isNull(messages.deletedAt)))
    .orderBy(asc(reminders.remindAt))
    .limit(MAX_REMINDERS);
}
