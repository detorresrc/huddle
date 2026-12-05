import { and, eq } from "drizzle-orm";
import type { Db } from "./index";
import { channelMembers, channels, teamMembers } from "./schema";

/**
 * A user may read/write a channel if they belong to its team and, for private
 * channels and DMs, are explicitly a channel member.
 */
export async function canAccessChannel(db: Db, userId: string, channelId: string): Promise<boolean> {
  const [row] = await db
    .select({ type: channels.type, teamId: channels.teamId })
    .from(channels)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, channels.teamId), eq(teamMembers.userId, userId)))
    .where(eq(channels.id, channelId))
    .limit(1);
  if (!row) return false;
  if (row.type === "public") return true;

  const [member] = await db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)))
    .limit(1);
  return !!member;
}
