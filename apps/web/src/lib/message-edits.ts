import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { channels, files, messages, notifications, pinnedMessages, reactions, savedMessages, teamMembers } from "@huddle/db";
import { channelTopic, MAX_MESSAGE_LENGTH, type MessageDTO } from "@huddle/shared/events";
import { db } from "./db";
import { getMessageDTO } from "./messages";
import { publish } from "./realtime";
import { removeFile } from "./storage";

type EditResult = { message?: MessageDTO; error?: string };
type DeleteResult = { ok?: true; error?: string };

async function loadMessage(channelId: string, messageId: string) {
  const [row] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** Team owners and admins may delete anyone's messages in their team. */
export async function isTeamModerator(userId: string, channelId: string) {
  const [row] = await db
    .select({ role: teamMembers.role })
    .from(channels)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, channels.teamId), eq(teamMembers.userId, userId)))
    .where(eq(channels.id, channelId))
    .limit(1);
  return row?.role === "owner" || row?.role === "admin";
}

async function liveReplyCount(rootId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.threadRootId, rootId), isNull(messages.deletedAt)));
  return row.n;
}

/** Changes a message's text. Only its author may do this. */
export async function editMessageBody(userId: string, channelId: string, messageId: string, body: string): Promise<EditResult> {
  const msg = await loadMessage(channelId, messageId);
  if (!msg) return { error: "This message no longer exists" };
  if (msg.authorId !== userId) return { error: "You can only edit your own messages" };

  const text = body.trim();
  if (text.length > MAX_MESSAGE_LENGTH) return { error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` };
  if (!text) {
    const [attached] = await db.select({ id: files.id }).from(files).where(eq(files.messageId, messageId)).limit(1);
    if (!attached) return { error: "A message needs text or a file. Delete it instead." };
  }
  if (text === msg.body) return { message: (await getMessageDTO(messageId))! };

  await db.update(messages).set({ body: text, editedAt: new Date() }).where(eq(messages.id, messageId));
  const message = (await getMessageDTO(messageId))!;
  await publish(channelTopic(channelId), { type: "message.updated", message });
  return { message };
}

/**
 * Deletes a message: its text, files, reactions and the notifications that quote it.
 * A thread root with live replies stays as a "deleted" placeholder so the replies keep their context.
 */
export async function deleteMessageById(userId: string, channelId: string, messageId: string): Promise<DeleteResult> {
  const msg = await loadMessage(channelId, messageId);
  if (!msg) return { error: "This message no longer exists" };
  if (msg.authorId !== userId && !(await isTeamModerator(userId, channelId))) {
    return { error: "You can only delete your own messages" };
  }

  const removedFiles = await db.transaction(async (tx) => {
    await tx.update(messages).set({ deletedAt: new Date(), body: "" }).where(eq(messages.id, messageId));
    await tx.delete(reactions).where(eq(reactions.messageId, messageId));
    await tx.delete(pinnedMessages).where(eq(pinnedMessages.messageId, messageId));
    await tx.delete(savedMessages).where(eq(savedMessages.messageId, messageId));
    await tx.delete(notifications).where(sql`${notifications.data}->>'messageId' = ${messageId}`);
    return tx.delete(files).where(eq(files.messageId, messageId)).returning({ storageKey: files.storageKey });
  });
  for (const f of removedFiles) await removeFile(f.storageKey).catch((e) => console.error("file delete failed", e));

  const topic = channelTopic(channelId);
  if (msg.threadRootId) {
    const count = await liveReplyCount(msg.threadRootId);
    await publish(topic, { type: "message.deleted", messageId, threadRootId: msg.threadRootId, rootReplyCount: count });
    // A deleted root disappears with its last reply.
    if (count === 0) {
      const [root] = await db
        .select({ deletedAt: messages.deletedAt })
        .from(messages)
        .where(eq(messages.id, msg.threadRootId))
        .limit(1);
      if (root?.deletedAt) await publish(topic, { type: "message.deleted", messageId: msg.threadRootId, threadRootId: null });
    }
  } else if ((await liveReplyCount(messageId)) > 0) {
    await publish(topic, { type: "message.updated", message: (await getMessageDTO(messageId, { includeDeleted: true }))! });
  } else {
    await publish(topic, { type: "message.deleted", messageId, threadRootId: null });
  }
  return { ok: true };
}

