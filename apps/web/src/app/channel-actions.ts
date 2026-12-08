"use server";

import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canAccessChannel, channelMembers, channels, teamMembers } from "@huddle/db";
import { userTopic } from "@huddle/shared/events";
import { channelNameSchema, channelTopicSchema } from "@/lib/channel-name";
import { db } from "@/lib/db";
import { publish, revokeChannels } from "@/lib/realtime";
import { getMembership, requireUser } from "@/lib/session";
import type { FormState } from "./actions";

const uuid = z.uuid();
/** Largest group conversation, counting the person who starts it. */
const MAX_GROUP_DM = 9;

async function teamMemberIds(teamId: string, userIds: string[]) {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({ id: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), inArray(teamMembers.userId, userIds)));
  return rows.map((r) => r.id);
}

/** People who should see sidebar changes for a channel: the team for public channels, else its members. */
async function audienceOf(channel: { id: string; teamId: string; type: string }) {
  const rows =
    channel.type === "public"
      ? await db.select({ id: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, channel.teamId))
      : await db.select({ id: channelMembers.userId }).from(channelMembers).where(eq(channelMembers.channelId, channel.id));
  return rows.map((r) => r.id);
}

/** Channel creators and team owners/admins manage a channel (members, archiving). */
async function canManage(userId: string, channel: { createdBy: string; teamId: string }) {
  if (channel.createdBy === userId) return true;
  const [row] = await db
    .select({ role: teamMembers.role })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, channel.teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  return row?.role === "owner" || row?.role === "admin";
}

async function loadChannel(channelId: string) {
  if (!uuid.safeParse(channelId).success) return null;
  const [row] = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1);
  return row ?? null;
}

/**
 * Finds or creates the direct conversation between the current user and the chosen people, then
 * opens it. One person makes a one-to-one DM; several make a group conversation.
 */
export async function startDm(slug: string, formData: FormData) {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  if (!membership) throw new Error("Not found");

  const chosen = [...new Set(formData.getAll("userId").map(String))].filter((id) => id && id !== me.id);
  const others = await teamMemberIds(membership.team.id, chosen);
  if (others.length === 0) redirect(`/t/${slug}`);
  if (others.length + 1 > MAX_GROUP_DM) throw new Error(`A group conversation can have at most ${MAX_GROUP_DM} people`);

  // A deterministic name makes the (team, name) unique index guarantee one conversation per set of people.
  const everyone = [me.id, ...others].sort();
  const name =
    everyone.length === 2
      ? `dm_${everyone.join("_")}`
      : `gdm_${createHash("sha256").update(everyone.join(",")).digest("hex").slice(0, 32)}`;

  await db.insert(channels).values({ teamId: membership.team.id, name, type: "dm", createdBy: me.id }).onConflictDoNothing();
  const [dm] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.teamId, membership.team.id), eq(channels.name, name)))
    .limit(1);
  await db
    .insert(channelMembers)
    .values(everyone.map((userId) => ({ channelId: dm.id, userId })))
    .onConflictDoNothing();

  await publish(others.map(userTopic), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  redirect(`/t/${slug}/c/${dm.id}`);
}

export async function addChannelMember(channelId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Choose someone to add" };
  const channel = await loadChannel(channelId);
  if (!channel || !(await canAccessChannel(db, me.id, channelId))) return { error: "Not found" };
  if (channel.type !== "private") return { error: "People can only be added to private channels" };
  if (channel.archivedAt) return { error: "This channel is archived" };
  if ((await teamMemberIds(channel.teamId, [userId])).length === 0) return { error: "That person is not in this team" };

  await db.insert(channelMembers).values({ channelId, userId }).onConflictDoNothing();
  await publish(userTopic(userId), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  return undefined;
}

/** Removes someone from a private channel. Channel creators and team owners/admins only. */
export async function removeChannelMember(channelId: string, userId: string): Promise<FormState> {
  const me = await requireUser();
  const channel = await loadChannel(channelId);
  if (!channel || !(await canAccessChannel(db, me.id, channelId))) return { error: "Not found" };
  if (channel.type !== "private") return { error: "People can only be removed from private channels" };
  if (userId === me.id) return { error: "Use Leave channel to leave" };
  if (!(await canManage(me.id, channel))) return { error: "Only the channel creator or a team admin can remove people" };

  await db.delete(channelMembers).where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)));
  await revokeChannels(userId, [channelId]);
  await publish(userTopic(userId), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  return undefined;
}

/** Leaves a private channel or a group conversation (one-to-one DMs can't be left). */
export async function leaveChannel(slug: string, channelId: string) {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  const channel = await loadChannel(channelId);
  if (!membership || !channel || channel.teamId !== membership.team.id) throw new Error("Not found");
  const isGroupDm = channel.type === "dm" && channel.name.startsWith("gdm_");
  if (channel.type !== "private" && !isGroupDm) throw new Error("Only private channels and group conversations can be left");

  await db.delete(channelMembers).where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, me.id)));
  await revokeChannels(me.id, [channelId]);
  revalidatePath("/t/[slug]", "layout");
  redirect(`/t/${slug}`);
}

async function setArchived(slug: string, channelId: string, archived: boolean): Promise<FormState> {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  const channel = await loadChannel(channelId);
  if (!membership || !channel || channel.teamId !== membership.team.id || !(await canAccessChannel(db, me.id, channelId))) {
    return { error: "Not found" };
  }
  if (channel.type === "dm") return { error: "Conversations can't be archived" };
  if (!(await canManage(me.id, channel))) return { error: "Only the channel creator or a team admin can do this" };

  if (archived) {
    // Keep at least one open public channel so the team always has somewhere to land.
    const [otherPublic] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(and(eq(channels.teamId, channel.teamId), eq(channels.type, "public"), isNull(channels.archivedAt), ne(channels.id, channelId)))
      .limit(1);
    if (channel.type === "public" && !otherPublic) return { error: "This is the team's last open public channel, so it can't be archived" };
  }

  await db.update(channels).set({ archivedAt: archived ? new Date() : null }).where(eq(channels.id, channelId));
  await publish((await audienceOf(channel)).map(userTopic), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  return undefined;
}

export async function archiveChannel(slug: string, channelId: string) {
  return setArchived(slug, channelId, true);
}

export async function unarchiveChannel(slug: string, channelId: string) {
  return setArchived(slug, channelId, false);
}

/** Renames a channel and/or sets its topic. Same permission as archiving. */
export async function updateChannel(slug: string, channelId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  const channel = await loadChannel(channelId);
  if (!membership || !channel || channel.teamId !== membership.team.id || !(await canAccessChannel(db, me.id, channelId))) {
    return { error: "Not found" };
  }
  if (channel.type === "dm") return { error: "Conversations can't be renamed" };
  if (channel.archivedAt) return { error: "Unarchive the channel before editing it" };
  if (!(await canManage(me.id, channel))) return { error: "Only the channel creator or a team admin can do this" };

  const name = channelNameSchema.safeParse(formData.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  const topic = channelTopicSchema.safeParse(formData.get("topic") ?? "");
  if (!topic.success) return { error: topic.error.issues[0].message };

  if (name.data !== channel.name) {
    const [taken] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(and(eq(channels.teamId, channel.teamId), eq(channels.name, name.data), ne(channels.id, channelId)))
      .limit(1);
    if (taken) return { error: "A channel with that name already exists" };
  }

  try {
    await db.update(channels).set({ name: name.data, topic: topic.data }).where(eq(channels.id, channelId));
  } catch {
    // Lost a race with another rename to the same name (unique index).
    return { error: "A channel with that name already exists" };
  }
  await publish((await audienceOf(channel)).map(userTopic), { type: "channels.changed" });
  revalidatePath("/t/[slug]", "layout");
  return undefined;
}
