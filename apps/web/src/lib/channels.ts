import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { channelMembers, channels, teamMembers, user } from "@huddle/db";
import { db } from "./db";

/** Channels the user can see: public ones, plus private ones they belong to. Archived ones last. */
async function visibleChannels(teamId: string, userId: string) {
  const memberships = await db
    .select({ id: channelMembers.channelId, muted: channelMembers.muted })
    .from(channelMembers)
    .where(eq(channelMembers.userId, userId));
  const mine = new Set(memberships.map((r) => r.id));
  const muted = new Set(memberships.filter((r) => r.muted).map((r) => r.id));
  const rows = await db
    .select({ id: channels.id, name: channels.name, type: channels.type, archivedAt: channels.archivedAt })
    .from(channels)
    .where(and(eq(channels.teamId, teamId), ne(channels.type, "dm")))
    .orderBy(asc(channels.name));
  return rows.filter((c) => c.type === "public" || mine.has(c.id)).map((c) => ({ ...c, muted: muted.has(c.id) }));
}

/** Open (not archived) channels for the sidebar. */
export async function listSidebarChannels(teamId: string, userId: string) {
  return (await visibleChannels(teamId, userId)).filter((c) => !c.archivedAt);
}

export async function listArchivedChannels(teamId: string, userId: string) {
  return (await visibleChannels(teamId, userId)).filter((c) => !!c.archivedAt);
}

/** The user's direct conversations, each labelled with the other people's names. */
export async function listDms(teamId: string, userId: string) {
  const me = alias(channelMembers, "me");
  const other = alias(channelMembers, "other");
  const rows = await db
    .select({ id: channels.id, channelName: channels.name, partnerId: user.id, partnerName: user.name, muted: me.muted })
    .from(channels)
    .innerJoin(me, and(eq(me.channelId, channels.id), eq(me.userId, userId)))
    .innerJoin(other, and(eq(other.channelId, channels.id), ne(other.userId, userId)))
    .innerJoin(user, eq(user.id, other.userId))
    .where(and(eq(channels.teamId, teamId), eq(channels.type, "dm")))
    .orderBy(asc(user.name));
  const byChannel = new Map<string, { names: string[]; ids: string[]; isGroup: boolean; muted: boolean }>();
  for (const r of rows) {
    const entry = byChannel.get(r.id) ?? { names: [], ids: [], isGroup: r.channelName.startsWith("gdm_"), muted: r.muted };
    entry.names.push(r.partnerName);
    entry.ids.push(r.partnerId);
    byChannel.set(r.id, entry);
  }
  // A group stays a group even if everyone else but one person left, so it isn't confused with the 1:1 DM.
  return [...byChannel.entries()]
    .map(([id, e]) => ({
      id,
      partnerName: e.names.join(", "),
      isGroup: e.isGroup,
      muted: e.muted,
      /** The other person in a one-to-one DM. */
      partnerId: e.isGroup ? null : e.ids[0],
    }))
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName));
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

/** A conversation's title: the other members' names (or "Only you" if everyone else left). */
export async function getDmTitle(channelId: string, userId: string) {
  const rows = await db
    .select({ name: user.name })
    .from(channelMembers)
    .innerJoin(user, eq(user.id, channelMembers.userId))
    .where(and(eq(channelMembers.channelId, channelId), ne(channelMembers.userId, userId)))
    .orderBy(asc(user.name));
  return rows.length ? rows.map((r) => r.name).join(", ") : "Only you";
}

export const ARCHIVED_ERROR = "This channel is archived. Unarchive it to post again.";

/** True if the channel is archived (read-only). */
export async function isArchived(channelId: string) {
  const [row] = await db.select({ archivedAt: channels.archivedAt }).from(channels).where(eq(channels.id, channelId)).limit(1);
  return !!row?.archivedAt;
}
