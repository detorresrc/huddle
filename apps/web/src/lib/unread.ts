import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { notifications } from "@huddle/db";
import { db } from "./db";

/**
 * Unread message counts per channel for one team. A channel is read up to the
 * member's `last_read_at`; before the user ever opened a public channel, only
 * messages since they joined the team count.
 */
export async function getUnreadCounts(teamId: string, userId: string): Promise<Record<string, number>> {
  const rows = await db.execute<{ channel_id: string; n: number }>(sql`
    select m.channel_id, count(*)::int as n
    from messages m
    join channels c on c.id = m.channel_id and c.team_id = ${teamId}
    join team_members tm on tm.team_id = c.team_id and tm.user_id = ${userId}
    left join channel_members cm on cm.channel_id = c.id and cm.user_id = ${userId}
    where m.author_id <> ${userId}
      and m.deleted_at is null
      and m.created_at > coalesce(cm.last_read_at, tm.joined_at)
      and (c.type = 'public' or cm.user_id is not null)
    group by m.channel_id
  `);
  return Object.fromEntries([...rows].map((r) => [r.channel_id, r.n]));
}

export async function getUnreadActivityCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}
