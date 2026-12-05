import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { messages, reactions, user } from "@huddle/db";
import type { FileDTO, MessageDTO, ReactionSummary } from "@huddle/shared/events";
import { filesForMessages, toFileDTO } from "./files";
import { db } from "./db";

export const PAGE_SIZE = 50;

type Row = {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: Date;
  threadRootId: string | null;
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
  const [rx, counts, fileRows] = await Promise.all([reactionsFor(ids), replyCounts(ids), filesForMessages(ids)]);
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
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    threadRootId: r.threadRootId,
    replyCount: counts.get(r.id) ?? 0,
    reactions: rx.get(r.id) ?? {},
    files: filesByMessage.get(r.id) ?? [],
  }));
}

const columns = {
  id: messages.id,
  channelId: messages.channelId,
  authorId: messages.authorId,
  authorName: user.name,
  body: messages.body,
  createdAt: messages.createdAt,
  threadRootId: messages.threadRootId,
};

/** Top-level messages, oldest first. `beforeId` pages backwards. */
export async function listChannelMessages(channelId: string, beforeId?: string) {
  const conditions = [eq(messages.channelId, channelId), isNull(messages.threadRootId), isNull(messages.deletedAt)];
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

/** The root message and all its replies, oldest first. */
export async function listThread(channelId: string, rootId: string) {
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(
      and(
        eq(messages.channelId, channelId),
        isNull(messages.deletedAt),
        sql`(${messages.id} = ${rootId} or ${messages.threadRootId} = ${rootId})`,
      ),
    )
    .orderBy(asc(messages.createdAt))
    .limit(500);
  return toDTOs(rows);
}

export async function getMessageDTO(id: string) {
  const rows = await db
    .select(columns)
    .from(messages)
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(and(eq(messages.id, id), isNull(messages.deletedAt)))
    .limit(1);
  return (await toDTOs(rows))[0] ?? null;
}

export async function getReactions(messageId: string) {
  return (await reactionsFor([messageId])).get(messageId) ?? {};
}
