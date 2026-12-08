import "server-only";
import { eq, sql } from "drizzle-orm";
import { teamMembers, userPreferences } from "@huddle/db";
import { presenceTopic, type PersonStatus } from "@huddle/shared/events";
import { db } from "./db";
import { publish } from "./realtime";

type Row = {
  statusEmoji: string | null;
  statusText: string | null;
  statusExpiresAt: Date | null;
  dndUntil: Date | null;
};

/** The status as others should see it now: expired parts are dropped. */
export function toStatus(r: Row, now = new Date()): PersonStatus {
  const live = !r.statusExpiresAt || r.statusExpiresAt > now;
  return {
    emoji: live ? r.statusEmoji : null,
    text: live ? r.statusText : null,
    expiresAt: live && r.statusExpiresAt ? r.statusExpiresAt.toISOString() : null,
    dndUntil: r.dndUntil && r.dndUntil > now ? r.dndUntil.toISOString() : null,
  };
}

const isEmpty = (s: PersonStatus) => !s.emoji && !s.text && !s.dndUntil;

/** Statuses of a team's members that are set right now. */
export async function teamStatuses(teamId: string): Promise<Record<string, PersonStatus>> {
  const rows = await db
    .select({
      userId: userPreferences.userId,
      statusEmoji: userPreferences.statusEmoji,
      statusText: userPreferences.statusText,
      statusExpiresAt: userPreferences.statusExpiresAt,
      dndUntil: userPreferences.dndUntil,
    })
    .from(userPreferences)
    .innerJoin(teamMembers, eq(teamMembers.userId, userPreferences.userId))
    .where(
      sql`${teamMembers.teamId} = ${teamId} and (${userPreferences.statusText} is not null or ${userPreferences.statusEmoji} is not null or ${userPreferences.dndUntil} > now())`,
    );
  const now = new Date();
  const out: Record<string, PersonStatus> = {};
  for (const r of rows) {
    const s = toStatus(r, now);
    if (!isEmpty(s)) out[r.userId] = s;
  }
  return out;
}

export async function myPreferences(userId: string) {
  const [row] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
  return row ?? null;
}

/** Tells every team the person is in about their new status. */
export async function publishStatus(userId: string) {
  const prefs = await myPreferences(userId);
  const status = toStatus(prefs ?? { statusEmoji: null, statusText: null, statusExpiresAt: null, dndUntil: null });
  const teams = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId));
  if (teams.length) await publish(teams.map((t) => presenceTopic(t.teamId)), { type: "status.changed", userId, status });
  return status;
}
