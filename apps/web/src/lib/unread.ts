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

/**
 * Where the person's unread messages start in a channel: the oldest top-level message from
 * someone else since they last read it (for a public channel never opened: since they joined),
 * how many there are, and whether the channel is muted for them.
 */
export async function channelReadState(channelId: string, userId: string) {
  const rows = await db.execute<{ first_id: string | null; n: number; muted: boolean }>(sql`
    with mark as (
      select coalesce(
        (select last_read_at from channel_members where channel_id = ${channelId} and user_id = ${userId}),
        (select tm.joined_at from team_members tm join channels c on c.team_id = tm.team_id
          where c.id = ${channelId} and tm.user_id = ${userId})
      ) as at
    ), unread as (
      select m.id, m.created_at from messages m, mark
      where m.channel_id = ${channelId} and m.thread_root_id is null and m.deleted_at is null
        and m.author_id <> ${userId} and m.created_at > mark.at
    )
    select
      (select id from unread order by created_at asc limit 1) as first_id,
      (select count(*)::int from unread) as n,
      coalesce((select muted from channel_members where channel_id = ${channelId} and user_id = ${userId}), false) as muted
  `);
  const r = [...rows][0];
  return {
    unread: r?.first_id ? { firstId: r.first_id, count: r.n } : null,
    muted: !!r?.muted,
  };
}

/**
 * The person's teams for the team switcher, each with how many messages they haven't read
 * there (muted conversations left out, as in the sidebar).
 */
export async function myTeamsWithUnread(userId: string) {
  const rows = await db.execute<{ id: string; name: string; slug: string; role: string; unread: number }>(sql`
    select t.id, t.name, t.slug, tm.role,
      (select count(*)::int
        from messages m
        join channels c on c.id = m.channel_id and c.team_id = t.id
        left join channel_members cm on cm.channel_id = c.id and cm.user_id = ${userId}
        where m.author_id <> ${userId}
          and m.deleted_at is null
          and m.created_at > coalesce(cm.last_read_at, tm.joined_at)
          and (c.type = 'public' or cm.user_id is not null)
          and coalesce(cm.muted, false) = false
      ) as unread
    from team_members tm
    join teams t on t.id = tm.team_id
    where tm.user_id = ${userId}
    order by lower(t.name)
  `);
  return [...rows];
}

/** One-to-one DMs: when the other person last read the conversation (for "Seen"). */
export async function partnerReadAt(channelId: string, userId: string): Promise<string | null> {
  const rows = await db.execute<{ last_read_at: Date | null }>(sql`
    select cm.last_read_at from channels c
    join channel_members cm on cm.channel_id = c.id and cm.user_id <> ${userId}
    where c.id = ${channelId} and c.type = 'dm' and c.name not like 'gdm\_%'
    limit 1
  `);
  const at = [...rows][0]?.last_read_at;
  return at ? new Date(at).toISOString() : null;
}
