"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, channelMembers, messages, pinnedMessages, reactions, savedMessages } from "@huddle/db";
import { REACTION_EMOJI_SET } from "@huddle/shared/emoji";
import { BUZZ_TEXT, channelTopic, MAX_PINS_PER_CHANNEL, MAX_SAVED_PER_USER, userTopic, type ReactionSummary } from "@huddle/shared/events";
import { ARCHIVED_ERROR, isArchived } from "@/lib/channels";
import { db } from "@/lib/db";
import { getMessageDTO, getReactions, listChannelMessages, listNewerMessages, listThread } from "@/lib/messages";
import { countPinned, countSaved, listPinned } from "@/lib/pins";
import { deleteMessageById, editMessageBody, messageHistory } from "@/lib/message-edits";
import { notifyReaction } from "@/lib/notify";
import { postMessage, type PostResult } from "@/lib/post-message";
import { publish } from "@/lib/realtime";
import { hit, tooFast, waitText, type LimitName } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

const uuid = z.uuid();

/** An error message when the person is over a limit, else undefined. */
function limited(name: LimitName, userId: string, what: string) {
  const r = hit(name, userId);
  return r.ok ? undefined : tooFast(what, r.retryAfterMs);
}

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
  quotedMessageId?: string | null,
): Promise<PostResult> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  const slow = limited("message", user.id, "sending messages");
  if (slow) return { error: slow };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  if (!fileIds.every((id) => uuid.safeParse(id).success)) return { error: "Invalid attachment" };
  if (quotedMessageId && !uuid.safeParse(quotedMessageId).success) return { error: "Invalid reply" };
  return postMessage(user.id, channelId, body, threadRootId, fileIds, "text", { quotedMessageId: quotedMessageId ?? null });
}

export async function toggleReaction(
  channelId: string,
  messageId: string,
  emoji: string,
): Promise<{ reactions?: ReactionSummary; error?: string }> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  const slow = limited("reaction", user.id, "reacting");
  if (slow) return { error: slow };
  if (!uuid.safeParse(messageId).success) return { error: "Not found" };
  if (!REACTION_EMOJI_SET.has(emoji)) return { error: "Unsupported emoji" };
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
  const slow = limited("edit", user.id, "editing messages");
  if (slow) return { error: slow };
  if (!uuid.safeParse(messageId).success) return { error: "This message no longer exists" };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  return editMessageBody(user.id, channelId, messageId, String(body));
}

export async function deleteMessage(channelId: string, messageId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  const slow = limited("edit", user.id, "deleting messages");
  if (slow) return { error: slow };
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

async function liveMessageIn(channelId: string, messageId: string) {
  if (!uuid.safeParse(messageId).success) return null;
  const [msg] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .limit(1);
  return msg ?? null;
}

/** Pins or unpins a message for everyone in the channel. */
export async function togglePin(channelId: string, messageId: string): Promise<{ pinned?: boolean; error?: string }> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  const slow = limited("reaction", user.id, "pinning messages");
  if (slow) return { error: slow };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  if (!(await liveMessageIn(channelId, messageId))) return { error: "This message no longer exists" };

  const removed = await db.delete(pinnedMessages).where(eq(pinnedMessages.messageId, messageId)).returning({ id: pinnedMessages.messageId });
  if (removed.length === 0) {
    if ((await countPinned(channelId)) >= MAX_PINS_PER_CHANNEL) {
      return { error: `A channel can have up to ${MAX_PINS_PER_CHANNEL} pinned messages. Unpin one first.` };
    }
    await db.insert(pinnedMessages).values({ messageId, channelId, pinnedBy: user.id }).onConflictDoNothing();
  }
  const dto = await getMessageDTO(messageId);
  if (dto) await publish(channelTopic(channelId), { type: "message.updated", message: dto });
  return { pinned: removed.length === 0 };
}

export async function loadPinned(channelId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  return listPinned(channelId);
}

/** Saves or unsaves a message for the current user only. */
export async function toggleSaved(channelId: string, messageId: string): Promise<{ saved?: boolean; error?: string }> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  const slow = limited("reaction", user.id, "saving messages");
  if (slow) return { error: slow };
  if (!(await liveMessageIn(channelId, messageId))) return { error: "This message no longer exists" };

  const removed = await db
    .delete(savedMessages)
    .where(and(eq(savedMessages.userId, user.id), eq(savedMessages.messageId, messageId)))
    .returning({ id: savedMessages.messageId });
  if (removed.length === 0) {
    if ((await countSaved(user.id)) >= MAX_SAVED_PER_USER) {
      return { error: `You can save up to ${MAX_SAVED_PER_USER} messages. Remove some from Saved first.` };
    }
    await db.insert(savedMessages).values({ userId: user.id, messageId }).onConflictDoNothing();
  }
  const saved = removed.length === 0;
  await publish(userTopic(user.id), { type: "saved.changed", messageId, saved });
  return { saved };
}

/** Earlier versions of an edited message, for anyone who can read the channel. */
export async function loadMessageHistory(channelId: string, messageId: string) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (!uuid.safeParse(messageId).success) return null;
  return messageHistory(channelId, messageId);
}

/**
 * Mutes or unmutes a channel for the current user. A muted channel shows no unread count and
 * sends no push notifications for ordinary messages; mentions and replies to you still notify.
 */
export async function setChannelMuted(channelId: string, muted: boolean) {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  await db
    .insert(channelMembers)
    // A first row for a public channel keeps the unread position the person already had.
    .values({
      channelId,
      userId: user.id,
      muted,
      lastReadAt: sql`coalesce((select tm.joined_at from team_members tm join channels c on c.team_id = tm.team_id where c.id = ${channelId} and tm.user_id = ${user.id}), now())`,
    })
    .onConflictDoUpdate({ target: [channelMembers.channelId, channelMembers.userId], set: { muted } });
  await publish(userTopic(user.id), { type: "channels.changed" });
  return { muted };
}

/** Buzz: shakes the screen of everyone in the conversation. Once per conversation every 30 seconds. */
export async function sendBuzz(channelId: string): Promise<PostResult> {
  const user = await requireUser();
  await assertAccess(user.id, channelId);
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  const r = hit("buzz", `${user.id}:${channelId}`);
  if (!r.ok) return { error: `You can buzz again in ${waitText(r.retryAfterMs)}.` };
  return postMessage(user.id, channelId, BUZZ_TEXT, null, [], "buzz");
}
