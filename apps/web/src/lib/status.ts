import "server-only";
import { eq, sql } from "drizzle-orm";
import { teamMembers, userPreferences } from "@huddle/db";
import { presenceTopic, type PersonStatus } from "@huddle/shared/events";
import { db } from "./db";
import { publish } from "./realtime";

type Row = Pick<
  typeof userPreferences.$inferSelect,
  | "statusEmoji"
  | "statusText"
  | "statusExpiresAt"
  | "statusShowWhenMessaged"
  | "availability"
  | "availabilityUntil"
  | "outOfOfficeEnabled"
  | "outOfOfficeMessage"
  | "outOfOfficeStart"
  | "outOfOfficeEnd"
>;

const statusColumns = {
  statusEmoji: userPreferences.statusEmoji,
  statusText: userPreferences.statusText,
  statusExpiresAt: userPreferences.statusExpiresAt,
  statusShowWhenMessaged: userPreferences.statusShowWhenMessaged,
  availability: userPreferences.availability,
  availabilityUntil: userPreferences.availabilityUntil,
  outOfOfficeEnabled: userPreferences.outOfOfficeEnabled,
  outOfOfficeMessage: userPreferences.outOfOfficeMessage,
  outOfOfficeStart: userPreferences.outOfOfficeStart,
  outOfOfficeEnd: userPreferences.outOfOfficeEnd,
};

const NONE: Row = {
  statusEmoji: null,
  statusText: null,
  statusExpiresAt: null,
  statusShowWhenMessaged: false,
  availability: null,
  availabilityUntil: null,
  outOfOfficeEnabled: false,
  outOfOfficeMessage: null,
  outOfOfficeStart: null,
  outOfOfficeEnd: null,
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * The status as others should see it now: an expired message or availability is dropped, and
 * an out of office that has ended is left out. One that hasn't started yet is kept, so browsers
 * can switch it on at its start time.
 */
export function toStatus(r: Row, now = new Date()): PersonStatus {
  const live = !r.statusExpiresAt || r.statusExpiresAt > now;
  const chosen = r.availability && (!r.availabilityUntil || r.availabilityUntil > now);
  const ooo = r.outOfOfficeEnabled && (!r.outOfOfficeEnd || r.outOfOfficeEnd > now);
  return {
    emoji: live ? r.statusEmoji : null,
    text: live ? r.statusText : null,
    expiresAt: live ? iso(r.statusExpiresAt) : null,
    showWhenMessaged: r.statusShowWhenMessaged,
    availability: chosen ? r.availability : null,
    availabilityUntil: chosen ? iso(r.availabilityUntil) : null,
    outOfOffice: ooo ? { message: r.outOfOfficeMessage ?? "", start: iso(r.outOfOfficeStart), end: iso(r.outOfOfficeEnd) } : null,
  };
}

const isEmpty = (s: PersonStatus) => !s.emoji && !s.text && !s.availability && !s.outOfOffice;

/** Statuses of a team's members that are set right now. */
export async function teamStatuses(teamId: string): Promise<Record<string, PersonStatus>> {
  const rows = await db
    .select({ userId: userPreferences.userId, ...statusColumns })
    .from(userPreferences)
    .innerJoin(teamMembers, eq(teamMembers.userId, userPreferences.userId))
    .where(
      sql`${teamMembers.teamId} = ${teamId} and (${userPreferences.statusText} is not null or ${userPreferences.statusEmoji} is not null
        or ${userPreferences.availability} is not null or ${userPreferences.outOfOfficeEnabled})`,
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

/**
 * Tells every team the person is in about their new status. The realtime gateway also reads
 * this event to hide people who chose "Appear offline".
 */
export async function publishStatus(userId: string) {
  const prefs = await myPreferences(userId);
  const status = toStatus(prefs ?? NONE);
  const teams = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId));
  if (teams.length) await publish(teams.map((t) => presenceTopic(t.teamId)), { type: "status.changed", userId, status });
  return status;
}
