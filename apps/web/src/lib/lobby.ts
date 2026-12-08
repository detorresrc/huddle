import "server-only";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { meetingLobby, user, type Meeting } from "@huddle/db";
import { db } from "./db";

/** An admission or refusal lasts this long: rejoining after a dropout is instant, the next day asks again. */
const DECISION_HOURS = 12;
/** A waiting screen polls every few seconds; anyone not seen for this long has given up. */
const WAITING_STALE_SECONDS = 15;

const decisionCutoff = () => sql`now() - make_interval(hours => ${DECISION_HOURS})`;

/** Only scheduled meetings have a waiting room. */
export const usesWaitingRoom = (m: Meeting) => m.waitingRoom && !!m.startsAt;

export type LobbyState = "admitted" | "waiting" | "denied";

/**
 * Where a non-host stands, and records that they are (still) waiting. `askAgain` turns a recent
 * refusal back into a request.
 */
export async function checkIn(meetingId: string, userId: string, { askAgain = false } = {}): Promise<LobbyState> {
  const [row] = await db
    .select({ status: meetingLobby.status, recent: sql<boolean>`${meetingLobby.decidedAt} > ${decisionCutoff()}` })
    .from(meetingLobby)
    .where(and(eq(meetingLobby.meetingId, meetingId), eq(meetingLobby.userId, userId)))
    .limit(1);

  if (row?.status === "admitted" && row.recent) return "admitted";
  if (row?.status === "denied" && row.recent && !askAgain) return "denied";

  if (row?.status === "waiting") {
    await db
      .update(meetingLobby)
      .set({ lastSeenAt: new Date() })
      .where(and(eq(meetingLobby.meetingId, meetingId), eq(meetingLobby.userId, userId)));
  } else {
    // New request, an old decision that ran out, or asking again after a refusal.
    const now = new Date();
    await db
      .insert(meetingLobby)
      .values({ meetingId, userId, status: "waiting", requestedAt: now, lastSeenAt: now })
      .onConflictDoUpdate({
        target: [meetingLobby.meetingId, meetingLobby.userId],
        set: { status: "waiting", requestedAt: now, lastSeenAt: now, decidedAt: null, decidedBy: null },
      });
  }
  return "waiting";
}

/** People whose waiting screen is open right now, longest-waiting first. */
export async function listWaiting(meetingId: string) {
  const rows = await db
    .select({ userId: meetingLobby.userId, name: user.name, image: user.image, since: meetingLobby.requestedAt })
    .from(meetingLobby)
    .innerJoin(user, eq(user.id, meetingLobby.userId))
    .where(
      and(
        eq(meetingLobby.meetingId, meetingId),
        eq(meetingLobby.status, "waiting"),
        gt(meetingLobby.lastSeenAt, sql`now() - make_interval(secs => ${WAITING_STALE_SECONDS})`),
      ),
    )
    .orderBy(asc(meetingLobby.requestedAt));
  return rows.map((r) => ({ ...r, since: r.since.toISOString() }));
}

/** A host's decision for people who are waiting. Returns how many were decided. */
export async function decide(meetingId: string, hostId: string, status: "admitted" | "denied", userIds: string[] | "all") {
  if (userIds !== "all" && userIds.length === 0) return 0;
  const rows = await db
    .update(meetingLobby)
    .set({ status, decidedAt: new Date(), decidedBy: hostId })
    .where(
      and(
        eq(meetingLobby.meetingId, meetingId),
        eq(meetingLobby.status, "waiting"),
        userIds === "all" ? undefined : inArray(meetingLobby.userId, userIds),
      ),
    )
    .returning({ userId: meetingLobby.userId });
  return rows.length;
}

/** After a host removes someone, they must ask to be let in again. */
export async function revokeAdmission(meetingId: string, userId: string) {
  await db.delete(meetingLobby).where(and(eq(meetingLobby.meetingId, meetingId), eq(meetingLobby.userId, userId)));
}
