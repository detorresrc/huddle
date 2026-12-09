import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { channels, files, messageEdits, messages, notifications, pinnedMessages, reactions, savedMessages, teamMembers } from "@huddle/db";
import { channelTopic, MAX_MESSAGE_LENGTH, type MessageDTO } from "@huddle/shared/events";
import { db } from "./db";
import { getMessageDTO } from "./messages";
import { publish } from "./realtime";
import { ensureLinkPreview } from "./link-preview";
import { firstLink, previewableUrl } from "./link-preview-parse";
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
  if (msg.kind === "buzz") return { error: "A buzz can't be edited" };
  if (msg.kind === "poll") return { error: "A poll can't be edited. Delete it and make a new one." };

  const text = body.trim();
  if (text.length > MAX_MESSAGE_LENGTH) return { error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` };
  if (!text) {
    const [attached] = await db.select({ id: files.id }).from(files).where(eq(files.messageId, messageId)).limit(1);
    if (!attached) return { error: "A message needs text or a file. Delete it instead." };
  }
  if (text === msg.body) return { message: (await getMessageDTO(messageId))! };

  const now = new Date();
  await db.transaction(async (tx) => {
    // Keep the text being replaced, so people can see what changed.
    await tx.insert(messageEdits).values({ messageId, body: msg.body, editedAt: now });
    const link = firstLink(text);
    await tx.update(messages).set({ body: text, editedAt: now, previewUrl: link ? previewableUrl(link) : null }).where(eq(messages.id, messageId));
  });
  const message = (await getMessageDTO(messageId))!;
  await publish(channelTopic(channelId), { type: "message.updated", message });
  const url = message.linkPreview ? null : (await db.select({ u: messages.previewUrl }).from(messages).where(eq(messages.id, messageId)))[0]?.u;
  if (url) {
    void ensureLinkPreview(url)
      .then(async (ok) => {
        const updated = ok ? await getMessageDTO(messageId) : null;
        if (updated) await publish(channelTopic(channelId), { type: "message.updated", message: updated });
      })
      .catch((err) => console.error("link preview failed", err));
  }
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
    // A deleted message keeps no trace of its text, including earlier versions.
    await tx.delete(messageEdits).where(eq(messageEdits.messageId, messageId));
    await tx.delete(savedMessages).where(eq(savedMessages.messageId, messageId));
    await tx.delete(notifications).where(sql`${notifications.data}->>'messageId' = ${messageId}`);
    return tx.delete(files).where(eq(files.messageId, messageId)).returning({ storageKey: files.storageKey, thumbKey: files.thumbKey });
  });
  for (const f of removedFiles) {
    for (const key of [f.storageKey, f.thumbKey]) if (key) await removeFile(key).catch((e) => console.error("file delete failed", e));
  }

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


export type MessageVersion = { body: string; at: string; current: boolean };

/**
 * Every version of a message, newest first: the current text, then each earlier text with the
 * time it was written. Messages edited before history was kept show only what was saved.
 */
export async function messageHistory(channelId: string, messageId: string): Promise<{ versions: MessageVersion[]; partial: boolean } | null> {
  const msg = await loadMessage(channelId, messageId);
  if (!msg) return null;
  const edits = await db
    .select({ body: messageEdits.body, editedAt: messageEdits.editedAt })
    .from(messageEdits)
    .where(eq(messageEdits.messageId, messageId))
    .orderBy(asc(messageEdits.editedAt))
    .limit(100);
  // edits[i] was written when edits[i-1] was replaced (the first one when the message was posted).
  const older = edits.map((e, i) => ({ body: e.body, at: (i === 0 ? msg.createdAt : edits[i - 1].editedAt).toISOString(), current: false }));
  const current = { body: msg.body, at: (msg.editedAt ?? msg.createdAt).toISOString(), current: true };
  return { versions: [current, ...older.reverse()], partial: !!msg.editedAt && edits.length === 0 };
}
