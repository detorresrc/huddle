import "server-only";
import { and, asc, desc, eq, exists, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { messages, pinnedMessages, reactions, user } from "@huddle/db";
import type { FileDTO, MessageDTO, ReactionSummary } from "@huddle/shared/events";
import { filesForMessages, toFileDTO } from "./files";
import { db } from "./db";

export const PAGE_SIZE = 50;

type Row = {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorImage: string | null;
  body: string;
  kind: "text" | "buzz";
  createdAt: Date;
  threadRootId: string | null;
  editedAt: Date | null;
  deletedAt: Date | null;
};

async function reactionsFor(ids: string[]): Promise<Map<string, ReactionSummary>> {
  const map = new Map<string, ReactionSummary>();
  if (ids.length === 0) return map;
  const rows = await db
    .select({ messageId: reactions.messageId, emoji: reactions.emoji, userId: reactions.userId })
    .from(reactions)
    .where(inArray(reactions.messageId, ids))
    .orderBy(asc(reactions.createdAt));
  for (const r of rows) {
    const summary = map.get(r.messageId) ?? {};
    (summary[r.emoji] ??= []).push(r.userId);
    map.set(r.messageId, summary);
  }
  return map;
}

async function pinsFor(ids: string[]): Promise<Map<string, NonNullable<MessageDTO["pin"]>>> {
  const map = new Map<string, NonNullable<MessageDTO["pin"]>>();
  if (ids.length === 0) return map;
  const rows = await db
    .select({ messageId: pinnedMessages.messageId, at: pinnedMessages.pinnedAt, byName: user.name })
    .from(pinnedMessages)
    .leftJoin(user, eq(user.id, pinnedMessages.pinnedBy))
    .where(inArray(pinnedMessages.messageId, ids));
  for (const r of rows) map.set(r.messageId, { byName: r.byName, at: r.at.toISOString() });
  return map;
}

async function replyCounts(ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (ids.length === 0) return map;
  const rows = await db
    .select({ root: messages.threadRootId, count: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(inArray(messages.threadRootId, ids), isNull(messages.deletedAt)))
    .groupBy(messages.threadRootId);
  for (const r of rows) if (r.root) map.set(r.root, r.count);
  return map;
}

async function toDTOs(rows: Row[]): Promise<MessageDTO[]> {
  const ids = rows.map((r) => r.id);
  const [rx, counts, fileRows, pins] = await Promise.all([reactionsFor(ids), replyCounts(ids), filesForMessages(ids), pinsFor(ids)]);
  const filesByMessage = new Map<string, FileDTO[]>();
  for (const f of fileRows) {
    if (!f.messageId) continue;
    const list = filesByMessage.get(f.messageId) ?? [];
    list.push(toFileDTO(f));
    filesByMessage.set(f.messageId, list);
  }
  return rows.map((r) => ({
    id: r.id,
    channelId: r.channelId,
    authorId: r.authorId,
    authorName: r.authorName,
    authorImage: r.authorImage,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    threadRootId: r.threadRootId,
    replyCount: counts.get(r.id) ?? 0,
    // A deleted message keeps nothing but its place in the conversation.
    reactions: r.deletedAt ? {} : (rx.get(r.id) ?? {}),
    files: r.deletedAt ? [] : (filesByMessage.get(r.id) ?? []),
    editedAt: r.editedAt ? r.editedAt.toISOString() : null,
    deleted: !!r.deletedAt,
    pin: r.deletedAt ? null : (pins.get(r.id) ?? null),
    kind: r.kind,
    ...(r.deletedAt ? { body: "" } : {}),
  }));
}

const columns = {
  id: messages.id,
  channelId: messages.channelId,
  authorId: messages.authorId,
  authorName: user.name,
  authorImage: user.image,
  body: messages.body,
  kind: messages.kind,
  createdAt: messages.createdAt,
  threadRootId: messages.threadRootId,
  editedAt: messages.editedAt,
  deletedAt: messages.deletedAt,
};

const reply = alias(messages, "reply");

/**
 * Live messages, plus deleted thread roots that still have live replies (shown as placeholders).
 * Built per query, not at import time: `next build` imports this file without a database.
 */
const visible = () =>
  or(
    isNull(messages.deletedAt),
    exists(
      db
        .select({ one: sql`1` })
        .from(reply)
        .where(and(eq(reply.threadRootId, messages.id), isNull(reply.deletedAt))),
    ),
  )!;

/** Top-level messages, oldest first. `beforeId` pages backwards. */
export async function listChannelMessages(channelId: string, beforeId?: string) {
  const conditions = [eq(messages.channelId, channelId), isNull(messages.threadRootId), visible()];
  if (beforeId) {
    conditions.push(
      lt(messages.createdAt, sql`(select created_at from messages where id = ${beforeId} and channel_id = ${channelId})`),
    );
  }
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt))
    .limit(PAGE_SIZE + 1);

  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE).reverse();
  return { messages: await toDTOs(page), hasMore };
}

/** Top-level messages posted after `afterId`, oldest first. `hasNewer` means more follow. */
export async function listNewerMessages(channelId: string, afterId: string) {
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(
      and(
        eq(messages.channelId, channelId),
        isNull(messages.threadRootId),
        visible(),
        gt(messages.createdAt, sql`(select created_at from messages where id = ${afterId} and channel_id = ${channelId})`),
      ),
    )
    .orderBy(asc(messages.createdAt))
    .limit(PAGE_SIZE + 1);
  return { messages: await toDTOs(rows.slice(0, PAGE_SIZE)), hasNewer: rows.length > PAGE_SIZE };
}

/**
 * The page of top-level messages around one message, for opening a search result.
 * A thread reply is shown through its root, with the thread open.
 * Returns null when the message isn't in the channel or was deleted.
 */
export async function listMessagesAround(channelId: string, messageId: string) {
  const [target] = await db
    .select({ id: messages.id, threadRootId: messages.threadRootId })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .limit(1);
  if (!target) return null;
  const anchorId = target.threadRootId ?? target.id;
  const anchorTime = sql`(select created_at from messages where id = ${anchorId} and channel_id = ${channelId})`;
  const base = [eq(messages.channelId, channelId), isNull(messages.threadRootId), visible()];
  const half = Math.floor(PAGE_SIZE / 2);

  const [older, newer] = await Promise.all([
    db
      .select(columns)
      .from(messages)
      .innerJoin(user, eq(user.id, messages.authorId))
      .where(and(...base, lte(messages.createdAt, anchorTime)))
      .orderBy(desc(messages.createdAt))
      .limit(half + 1),
    db
      .select(columns)
      .from(messages)
      .innerJoin(user, eq(user.id, messages.authorId))
      .where(and(...base, gt(messages.createdAt, anchorTime)))
      .orderBy(asc(messages.createdAt))
      .limit(half + 1),
  ]);
  if (!older.some((r) => r.id === anchorId)) return null; // the root is gone

  const rows = [...older.slice(0, half).reverse(), ...newer.slice(0, half)];
  return {
    messages: await toDTOs(rows),
    hasMore: older.length > half,
    hasNewer: newer.length > half,
    threadRootId: target.threadRootId,
  };
}

/** The root message and all its replies, oldest first. */
export async function listThread(channelId: string, rootId: string) {
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(
      and(
        eq(messages.channelId, channelId),
        // The root may be a placeholder; replies must be live.
        or(and(eq(messages.id, rootId), visible()), and(eq(messages.threadRootId, rootId), isNull(messages.deletedAt))),
      ),
    )
    .orderBy(asc(messages.createdAt))
    .limit(500);
  return toDTOs(rows);
}

export async function getMessageDTO(id: string, { includeDeleted = false } = {}) {
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(includeDeleted ? eq(messages.id, id) : and(eq(messages.id, id), isNull(messages.deletedAt)))
    .limit(1);
  return (await toDTOs(rows))[0] ?? null;
}

export async function getReactions(messageId: string) {
  return (await reactionsFor([messageId])).get(messageId) ?? {};
}
