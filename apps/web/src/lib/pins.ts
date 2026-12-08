import "server-only";
import { and, desc, eq, exists, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { channelMembers, channels, messages, pinnedMessages, savedMessages, user } from "@huddle/db";
import { db } from "./db";

export type MessageSummary = {
  id: string;
  channelId: string;
  channelName: string;
  channelType: "public" | "private" | "dm";
  authorName: string;
  authorImage: string | null;
  body: string;
  createdAt: string;
  threadRootId: string | null;
  fileCount: number;
};

const pinner = alias(user, "pinner");

const summaryColumns = {
  id: messages.id,
  channelId: messages.channelId,
  channelName: channels.name,
  channelType: channels.type,
  authorName: user.name,
  authorImage: user.image,
  body: messages.body,
  createdAt: messages.createdAt,
  threadRootId: messages.threadRootId,
  fileCount: sql<number>`(select count(*)::int from files f where f.message_id = ${messages.id})`,
};

/** The channel's pinned messages, most recently pinned first. */
export async function listPinned(channelId: string) {
  const rows = await db
    .select({ ...summaryColumns, pinnedAt: pinnedMessages.pinnedAt, pinnedByName: pinner.name })
    .from(pinnedMessages)
    .innerJoin(messages, eq(messages.id, pinnedMessages.messageId))
    .innerJoin(channels, eq(channels.id, messages.channelId))
    .innerJoin(user, eq(user.id, messages.authorId))
    .leftJoin(pinner, eq(pinner.id, pinnedMessages.pinnedBy))
    .where(and(eq(pinnedMessages.channelId, channelId), isNull(messages.deletedAt)))
    .orderBy(desc(pinnedMessages.pinnedAt));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), pinnedAt: r.pinnedAt.toISOString() }));
}

export async function countPinned(channelId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pinnedMessages)
    .where(eq(pinnedMessages.channelId, channelId));
  return row?.n ?? 0;
}

/** Ids of the messages in this channel the user saved. */
export async function savedIdsInChannel(userId: string, channelId: string) {
  const rows = await db
    .select({ id: savedMessages.messageId })
    .from(savedMessages)
    .innerJoin(messages, eq(messages.id, savedMessages.messageId))
    .where(and(eq(savedMessages.userId, userId), eq(messages.channelId, channelId)));
  return rows.map((r) => r.id);
}

/**
 * The user's saved messages in a team, newest saved first. Messages in channels they can no
 * longer read (left a private channel) and deleted messages are left out.
 */
export async function listSaved(userId: string, teamId: string) {
  const readable = or(
    eq(channels.type, "public"),
    exists(
      db
        .select({ one: sql`1` })
        .from(channelMembers)
        .where(and(eq(channelMembers.channelId, channels.id), eq(channelMembers.userId, userId))),
    ),
  );
  const rows = await db
    .select({ ...summaryColumns, savedAt: savedMessages.savedAt })
    .from(savedMessages)
    .innerJoin(messages, eq(messages.id, savedMessages.messageId))
    .innerJoin(channels, eq(channels.id, messages.channelId))
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(and(eq(savedMessages.userId, userId), eq(channels.teamId, teamId), isNull(messages.deletedAt), readable))
    .orderBy(desc(savedMessages.savedAt))
    .limit(200);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), savedAt: r.savedAt.toISOString() }));
}

export async function countSaved(userId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(savedMessages)
    .where(eq(savedMessages.userId, userId));
  return row?.n ?? 0;
}

