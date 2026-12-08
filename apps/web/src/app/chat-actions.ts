"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, messages, reactions } from "@huddle/db";
import { channelTopic, REACTION_EMOJIS, type ReactionSummary } from "@huddle/shared/events";
import { ARCHIVED_ERROR, isArchived } from "@/lib/channels";
import { db } from "@/lib/db";
import { getReactions, listChannelMessages, listNewerMessages, listThread } from "@/lib/messages";
import { deleteMessageById, editMessageBody } from "@/lib/message-edits";
import { notifyReaction } from "@/lib/notify";
import { postMessage, type PostResult } from "@/lib/post-message";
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
  fileIds: string[] = [],
): Promise<PostResult> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  if (!fileIds.every((id) => uuid.safeParse(id).success)) return { error: "Invalid attachment" };
  return postMessage(user.id, channelId, body, threadRootId, fileIds);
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
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };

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
    void notifyReaction({ messageId, channelId, reactorId: user.id, reactorName: user.name, emoji });
  }

  const summary = await getReactions(messageId);
  await publish(channelTopic(channelId), { type: "reaction.updated", messageId, reactions: summary });
  return { reactions: summary };
}

export async function editMessage(channelId: string, messageId: string, body: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(messageId).success) return { error: "This message no longer exists" };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  return editMessageBody(user.id, channelId, messageId, String(body));
}

export async function deleteMessage(channelId: string, messageId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(messageId).success) return { error: "This message no longer exists" };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  return deleteMessageById(user.id, channelId, messageId);
}

export async function loadOlderMessages(channelId: string, beforeId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(beforeId).success) throw new Error("Not found");
  return listChannelMessages(channelId, beforeId);
}

export async function loadNewerMessages(channelId: string, afterId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(afterId).success) throw new Error("Not found");
  return listNewerMessages(channelId, afterId);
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
