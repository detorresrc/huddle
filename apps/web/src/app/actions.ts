"use server";

import { randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { channelMembers, channels, teamMembers, teams } from "@huddle/db";
import { channelNameSchema } from "@/lib/channel-name";
import { db } from "@/lib/db";
import { presenceTopic } from "@huddle/shared/events";
import { revokeChannels, revokeTopics } from "@/lib/realtime";
import { getMembership, requireUser } from "@/lib/session";

export type FormState = { error?: string } | undefined;

const teamNameSchema = z.string().trim().min(2, "Name must be at least 2 characters").max(60);

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "team"
  );
}

export async function createTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = teamNameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const slug = `${slugify(parsed.data)}-${randomBytes(3).toString("hex")}`;

  await db.transaction(async (tx) => {
    const [team] = await tx
      .insert(teams)
      .values({
        name: parsed.data,
        slug,
        inviteCode: randomBytes(16).toString("base64url"),
        createdBy: user.id,
      })
      .returning();
    await tx.insert(teamMembers).values({ teamId: team.id, userId: user.id, role: "owner" });
    await tx
      .insert(channels)
      .values({ teamId: team.id, name: "general", type: "public", createdBy: user.id });
  });

  revalidatePath("/teams");
  redirect(`/t/${slug}`);
}

export async function createChannel(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) return { error: "You are not a member of this team" };

  const parsed = channelNameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const isPrivate = formData.get("private") === "on";
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(channels)
      .values({
        teamId: membership.team.id,
        name: parsed.data,
        type: isPrivate ? "private" : "public",
        createdBy: user.id,
      })
      .onConflictDoNothing()
      .returning();
    if (row && isPrivate) await tx.insert(channelMembers).values({ channelId: row.id, userId: user.id });
    return row;
  });
  if (!created) return { error: "A channel with that name already exists" };

  revalidatePath("/t/[slug]", "layout");
  redirect(`/t/${slug}/c/${created.id}`);
}

export async function joinTeam(code: string) {
  const user = await requireUser();
  const [team] = await db.select().from(teams).where(eq(teams.inviteCode, code)).limit(1);
  if (!team) redirect("/teams");

  await db
    .insert(teamMembers)
    .values({ teamId: team.id, userId: user.id, role: "member" })
    .onConflictDoNothing();

  revalidatePath("/teams");
  redirect(`/t/${team.slug}`);
}

export async function leaveTeam(slug: string) {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) redirect("/teams");
  if (membership.role === "owner") return; // owners must transfer ownership first (not built yet)
  const teamChannelIds = (
    await db.select({ id: channels.id }).from(channels).where(eq(channels.teamId, membership.team.id))
  ).map((c) => c.id);
  await db.transaction(async (tx) => {
    await tx.delete(teamMembers).where(and(eq(teamMembers.teamId, membership.team.id), eq(teamMembers.userId, user.id)));
    // Rejoining later must not quietly restore access to private channels and conversations.
    if (teamChannelIds.length) {
      await tx.delete(channelMembers).where(and(eq(channelMembers.userId, user.id), inArray(channelMembers.channelId, teamChannelIds)));
    }
  });
  await revokeChannels(user.id, teamChannelIds);
  await revokeTopics(user.id, [presenceTopic(membership.team.id)]);
  revalidatePath("/teams");
  redirect("/teams");
}
