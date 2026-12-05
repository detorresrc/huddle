import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { channelMembers, channels, teamMembers, user } from "@huddle/db";
import { db } from "./db";

/** Public channels, plus private channels the user belongs to. */
export async function listSidebarChannels(teamId: string, userId: string) {
  const mine = db.select({ id: channelMembers.channelId }).from(channelMembers).where(eq(channelMembers.userId, userId));
  const rows = await db
    .select({ id: channels.id, name: channels.name, type: channels.type })
    .from(channels)
    .where(and(eq(channels.teamId, teamId), ne(channels.type, "dm")))
    .orderBy(asc(channels.name));
  const mineIds = new Set((await mine).map((r) => r.id));
  return rows.filter((c) => c.type === "public" || mineIds.has(c.id));
}

/** The user's direct-message conversations, labelled with the other person's name. */
export async function listDms(teamId: string, userId: string) {
  const me = alias(channelMembers, "me");
  const other = alias(channelMembers, "other");
  return db
    .select({ id: channels.id, partnerId: user.id, partnerName: user.name })
    .from(channels)
    .innerJoin(me, and(eq(me.channelId, channels.id), eq(me.userId, userId)))
    .innerJoin(other, and(eq(other.channelId, channels.id), ne(other.userId, userId)))
    .innerJoin(user, eq(user.id, other.userId))
    .where(and(eq(channels.teamId, teamId), eq(channels.type, "dm")))
    .orderBy(asc(user.name));
}

export async function listTeamMembers(teamId: string) {
  return db
    .select({ id: user.id, name: user.name })
    .from(teamMembers)
    .innerJoin(user, eq(user.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, teamId))
    .orderBy(asc(user.name));
}

export async function listChannelMembers(channelId: string) {
  return db
    .select({ id: user.id, name: user.name })
    .from(channelMembers)
    .innerJoin(user, eq(user.id, channelMembers.userId))
    .where(eq(channelMembers.channelId, channelId))
    .orderBy(asc(user.name));
}

/** Team members who are not yet in the channel. */
export async function listAddableMembers(teamId: string, channelId: string) {
  const inChannel = (await listChannelMembers(channelId)).map((m) => m.id);
  const all = await listTeamMembers(teamId);
  return all.filter((m) => !inChannel.includes(m.id));
}

export async function getDmPartnerName(channelId: string, userId: string) {
  const [row] = await db
    .select({ name: user.name })
    .from(channelMembers)
    .innerJoin(user, eq(user.id, channelMembers.userId))
    .where(and(eq(channelMembers.channelId, channelId), ne(channelMembers.userId, userId)))
    .limit(1);
  return row?.name ?? "Direct message";
}

