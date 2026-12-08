"use server";

import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { teamInvitations, teamMembers, teams } from "@huddle/db";
import { userTopic } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { publish } from "@/lib/realtime";
import { getMembership, requireUser } from "@/lib/session";
import { can, deleteTeamCompletely, removeFromTeam, type Role } from "@/lib/team-admin";

export type TeamState = { error?: string; ok?: string } | undefined;

const teamNameSchema = z.string().trim().min(2, "Name must be at least 2 characters").max(60, "Keep the name under 60 characters");

/** The current user's membership, or an error. */
async function actor(slug: string) {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  if (!membership) return { error: "You are not a member of this team" } as const;
  return { me, team: membership.team, role: membership.role as Role };
}

async function targetRole(teamId: string, userId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: teamMembers.role })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  return (row?.role as Role | undefined) ?? null;
}

function refresh(slug: string) {
  revalidatePath(`/t/${slug}/members`);
  revalidatePath("/t/[slug]", "layout");
}

/** Owner only: make someone an admin or a member. */
export async function changeRole(slug: string, userId: string, role: "admin" | "member"): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.changeRoles(a.role)) return { error: "Only the team owner can change roles" };
  if (!["admin", "member"].includes(role)) return { error: "Unknown role" };
  if (userId === a.me.id) return { error: "Transfer ownership to change your own role" };
  const current = await targetRole(a.team.id, userId);
  if (!current) return { error: "That person isn't in this team" };
  if (current === "owner") return { error: "Transfer ownership instead" };
  await db.update(teamMembers).set({ role }).where(and(eq(teamMembers.teamId, a.team.id), eq(teamMembers.userId, userId)));
  await publish(userTopic(userId), { type: "channels.changed" });
  refresh(slug);
  return { ok: role === "admin" ? "Made an admin" : "Made a member" };
}

/** Owner: anyone but themselves. Admins: members only. */
export async function removeMember(slug: string, userId: string): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (userId === a.me.id) return { error: "Use Leave team to leave" };
  const current = await targetRole(a.team.id, userId);
  if (!current) return { error: "That person isn't in this team" };
  if (!can.remove(a.role, current)) {
    return { error: a.role === "admin" ? "Admins can remove members, not other admins or the owner" : "Only owners and admins can remove people" };
  }
  await removeFromTeam(a.team.id, userId);
  refresh(slug);
  return { ok: "Removed from the team" };
}

/** Owner only: hand the team to someone else. The old owner becomes an admin. */
export async function transferOwnership(slug: string, userId: string): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.transfer(a.role)) return { error: "Only the team owner can do this" };
  if (userId === a.me.id) return { error: "You already own this team" };
  if (!(await targetRole(a.team.id, userId))) return { error: "That person isn't in this team" };
  await db.transaction(async (tx) => {
    await tx.update(teamMembers).set({ role: "admin" }).where(and(eq(teamMembers.teamId, a.team.id), eq(teamMembers.userId, a.me.id)));
    await tx.update(teamMembers).set({ role: "owner" }).where(and(eq(teamMembers.teamId, a.team.id), eq(teamMembers.userId, userId)));
  });
  await publish([userTopic(userId), userTopic(a.me.id)], { type: "channels.changed" });
  refresh(slug);
  return { ok: "Ownership transferred. You're now an admin." };
}

/** Makes a new invite link; the old one stops working. */
export async function resetInviteLink(slug: string): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.manageInvites(a.role)) return { error: "Only owners and admins can do this" };
  await db.update(teams).set({ inviteCode: randomBytes(16).toString("base64url") }).where(eq(teams.id, a.team.id));
  refresh(slug);
  return { ok: "New invite link created. The old link no longer works." };
}

export async function cancelInvitation(slug: string, invitationId: string): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.manageInvites(a.role)) return { error: "Only owners and admins can do this" };
  if (!z.uuid().safeParse(invitationId).success) return { error: "Not found" };
  await db
    .delete(teamInvitations)
    .where(and(eq(teamInvitations.id, invitationId), eq(teamInvitations.teamId, a.team.id), isNull(teamInvitations.acceptedAt)));
  refresh(slug);
  return { ok: "Invitation cancelled" };
}

export async function renameTeam(slug: string, _prev: TeamState, formData: FormData): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.rename(a.role)) return { error: "Only owners and admins can rename the team" };
  const parsed = teamNameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  // The address (slug) stays the same, so links keep working.
  await db.update(teams).set({ name: parsed.data }).where(eq(teams.id, a.team.id));
  refresh(slug);
  revalidatePath("/teams");
  return { ok: "Team renamed" };
}

/** Owner only, after typing the team's name. */
export async function deleteTeam(slug: string, _prev: TeamState, formData: FormData): Promise<TeamState> {
  const a = await actor(slug);
  if ("error" in a) return { error: a.error };
  if (!can.delete(a.role)) return { error: "Only the team owner can delete the team" };
  if (String(formData.get("confirm") ?? "").trim() !== a.team.name) return { error: "Type the team's name exactly to confirm" };
  await deleteTeamCompletely(a.team.id, a.team.name);
  revalidatePath("/teams");
  redirect("/teams");
}
