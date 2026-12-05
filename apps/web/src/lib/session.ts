import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { channels, teamMembers, teams } from "@huddle/db";
import { auth } from "./auth";
import { db } from "./db";

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

/** Returns the signed-in user or redirects to /login (optionally coming back to `returnTo`). */
export async function requireUser(returnTo?: string) {
  const session = await getSession();
  if (!session) redirect(returnTo ? `/login?next=${encodeURIComponent(returnTo)}` : "/login");
  return session.user;
}

/** Returns the team and the user's role, or null if the user is not a member. */
export async function getMembership(userId: string, slug: string) {
  const [row] = await db
    .select({ team: teams, role: teamMembers.role })
    .from(teams)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, teams.id), eq(teamMembers.userId, userId)))
    .where(eq(teams.slug, slug))
    .limit(1);
  return row ?? null;
}

export async function getChannelInTeam(teamId: string, channelId: string) {
  const [row] = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.teamId, teamId)))
    .limit(1);
  return row ?? null;
}
