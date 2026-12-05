"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, messages, reactions } from "@huddle/db";
import { channelTopic, MAX_MESSAGE_LENGTH, REACTION_EMOJIS, type MessageDTO, type ReactionSummary } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { getMessageDTO, getReactions, listChannelMessages, listThread } from "@/lib/messages";
import { publish } from "@/lib/realtime";
import { requireUser } from "@/lib/session";

const uuid = z.uuid();

async function assertAccess(userId: string, channelId: string) {
  if (!uuid.safeParse(channelId).success || !(await canAccessChannel(db, userId, channelId))) {
    throw new Error("Not found");
  }
}

export async function sendMessage(
  channelId: string,
  body: string,
  threadRootId?: string | null,
): Promise<{ message?: MessageDTO; rootReplyCount?: number; error?: string }> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);

  const text = body.trim();
  if (!text) return { error: "Message is empty" };
  if (text.length > MAX_MESSAGE_LENGTH) return { error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` };

  if (threadRootId) {
    // The root must be a top-level message in this channel.
    const [root] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.id, threadRootId),
          eq(messages.channelId, channelId),
          isNull(messages.threadRootId),
          isNull(messages.deletedAt),
        ),
      )
      .limit(1);
    if (!root) return { error: "Thread not found" };
  }

  const [row] = await db
    .insert(messages)
    .values({ channelId, authorId: user.id, body: text, threadRootId: threadRootId ?? null })
    .returning({ id: messages.id });

  const message = (await getMessageDTO(row.id))!;
  let rootReplyCount: number | undefined;
  if (threadRootId) {
    const [c] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.threadRootId, threadRootId), isNull(messages.deletedAt)));
    rootReplyCount = c.n;
  }

  await publish(channelTopic(channelId), { type: "message.created", message, rootReplyCount });
  return { message, rootReplyCount };
}

export async function toggleReaction(
  channelId: string,
  messageId: string,
  emoji: string,
): Promise<{ reactions?: ReactionSummary; error?: string }> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(messageId).success) return { error: "Not found" };
  if (!(REACTION_EMOJIS as readonly string[]).includes(emoji)) return { error: "Unsupported emoji" };

  const [msg] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .limit(1);
  if (!msg) return { error: "Not found" };

  const removed = await db
    .delete(reactions)
    .where(and(eq(reactions.messageId, messageId), eq(reactions.userId, user.id), eq(reactions.emoji, emoji)))
    .returning({ id: reactions.messageId });
  if (removed.length === 0) {
    await db.insert(reactions).values({ messageId, userId: user.id, emoji }).onConflictDoNothing();
  }

  const summary = await getReactions(messageId);
  await publish(channelTopic(channelId), { type: "reaction.updated", messageId, reactions: summary });
  return { reactions: summary };
}

export async function loadOlderMessages(channelId: string, beforeId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(beforeId).success) throw new Error("Not found");
  return listChannelMessages(channelId, beforeId);
}

export async function loadLatestMessages(channelId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  return listChannelMessages(channelId);
}

export async function loadThread(channelId: string, rootId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(rootId).success) throw new Error("Not found");
  return listThread(channelId, rootId);
}
