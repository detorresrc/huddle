import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { teamInvitations, teams, user } from "@huddle/db";
import { db } from "./db";

export const INVITE_TTL_DAYS = 7;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newInviteToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

/** A pending, unexpired invitation with its team and inviter, or null. */
export async function findOpenInvitation(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db
    .select({ invitation: teamInvitations, teamName: teams.name, teamSlug: teams.slug, inviterName: user.name })
    .from(teamInvitations)
    .innerJoin(teams, eq(teams.id, teamInvitations.teamId))
    .innerJoin(user, eq(user.id, teamInvitations.invitedBy))
    .where(
      and(
        eq(teamInvitations.tokenHash, hashToken(token)),
        isNull(teamInvitations.acceptedAt),
        gt(teamInvitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}
