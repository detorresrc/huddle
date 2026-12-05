"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canAccessChannel, channelMembers, channels, teamMembers } from "@huddle/db";
import { userTopic } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { publish } from "@/lib/realtime";
import { getMembership, requireUser } from "@/lib/session";
import type { FormState } from "./actions";

const uuid = z.uuid();

async function isTeamMember(teamId: string, userId: string) {
  const [row] = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  return !!row;
}

/** Finds or creates the one-to-one DM between the current user and `partnerId`, then opens it. */
export async function startDm(slug: string, formData: FormData) {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  if (!membership) throw new Error("Not found");

  const partnerId = String(formData.get("userId") ?? "");
  if (!partnerId || partnerId === me.id) redirect(`/t/${slug}`);
  if (!(await isTeamMember(membership.team.id, partnerId))) throw new Error("Not found");

  // A deterministic name makes the (team, name) unique index guarantee one DM per pair.
  const name = `dm_${[me.id, partnerId].sort().join("_")}`;
  await db
    .insert(channels)
    .values({ teamId: membership.team.id, name, type: "dm", createdBy: me.id })
    .onConflictDoNothing();
  const [dm] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.teamId, membership.team.id), eq(channels.name, name)))
    .limit(1);

  await db
    .insert(channelMembers)
    .values([
      { channelId: dm.id, userId: me.id },
      { channelId: dm.id, userId: partnerId },
    ])
    .onConflictDoNothing();

  await publish(userTopic(partnerId), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  redirect(`/t/${slug}/c/${dm.id}`);
}

export async function addChannelMember(channelId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const userId = String(formData.get("userId") ?? "");
  if (!uuid.safeParse(channelId).success || !userId) return { error: "Choose someone to add" };
  if (!(await canAccessChannel(db, me.id, channelId))) return { error: "Not found" };

  const [channel] = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1);
  if (!channel || channel.type !== "private") return { error: "People can only be added to private channels" };
  if (!(await isTeamMember(channel.teamId, userId))) return { error: "That person is not in this team" };

  await db.insert(channelMembers).values({ channelId, userId }).onConflictDoNothing();
  await publish(userTopic(userId), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  return undefined;
}

export async function leaveChannel(slug: string, channelId: string) {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  if (!membership || !uuid.safeParse(channelId).success) throw new Error("Not found");

  const [channel] = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.teamId, membership.team.id)))
    .limit(1);
  if (!channel || channel.type !== "private") throw new Error("Only private channels can be left");

  await db
    .delete(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, me.id)));
  revalidatePath("/t/[slug]", "layout");
  redirect(`/t/${slug}`);
}
