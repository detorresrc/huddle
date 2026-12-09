import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { files, messages, polls } from "@huddle/db";
import { channelTopic, MAX_ATTACHMENTS, MAX_MESSAGE_LENGTH, type MessageDTO } from "@huddle/shared/events";
import { db } from "./db";
import { getMessageDTO } from "./messages";
import { ensureLinkPreview } from "./link-preview";
import { firstLink, previewableUrl } from "./link-preview-parse";
import { notifyNewMessage } from "./notify";
import { publish } from "./realtime";

export type PostResult = { message?: MessageDTO; rootReplyCount?: number; error?: string };

/**
 * Stores a message and pushes it to subscribers. The caller must already have
 * checked that the user may access the channel.
 */
export async function postMessage(
  userId: string,
  channelId: string,
  body: string,
  threadRootId?: string | null,
  fileIds: string[] = [],
  kind: "text" | "buzz" | "poll" = "text",
  extra: {
    quotedMessageId?: string | null;
    forwardedFromName?: string | null;
    poll?: { options: { id: string; text: string }[]; multiple: boolean };
    /** Files already stored for this message by the caller (forwarding copies them). */
    preparedFiles?: (typeof files.$inferInsert)[];
  } = {},
): Promise<PostResult> {
  const text = body.trim();
  if (!text && fileIds.length === 0 && !extra.preparedFiles?.length) return { error: "Message is empty" };
  if (fileIds.length > MAX_ATTACHMENTS) return { error: `You can attach up to ${MAX_ATTACHMENTS} files` };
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
        ),
      )
      .limit(1);
    if (!root) return { error: "Thread not found" };
  }

  if (fileIds.length > 0) {
    // Attachments must be the sender's own, unattached uploads for this channel.
    const owned = await db
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          inArray(files.id, fileIds),
          eq(files.uploadedBy, userId),
          eq(files.channelId, channelId),
          isNull(files.messageId),
        ),
      );
    if (owned.length !== new Set(fileIds).size) return { error: "An attachment could not be found. Please upload it again." };
  }

  if (extra.quotedMessageId) {
    // A quote must point at a live message in the same channel.
    const [q] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, extra.quotedMessageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
      .limit(1);
    if (!q) return { error: "The message you're replying to no longer exists" };
  }

  const link = kind === "text" ? firstLink(text) : null;
  const previewUrl = link ? previewableUrl(link) : null;

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(messages)
      .values({
        channelId,
        authorId: userId,
        body: text,
        threadRootId: threadRootId ?? null,
        kind,
        quotedMessageId: extra.quotedMessageId ?? null,
        forwardedFromName: extra.forwardedFromName ?? null,
        previewUrl,
      })
      .returning({ id: messages.id });
    if (extra.poll) await tx.insert(polls).values({ messageId: created.id, options: extra.poll.options, multiple: extra.poll.multiple });
    if (extra.preparedFiles?.length) {
      await tx.insert(files).values(extra.preparedFiles.map((f) => ({ ...f, messageId: created.id, channelId })));
    }
    if (fileIds.length > 0) {
      await tx
        .update(files)
        .set({ messageId: created.id })
        .where(and(inArray(files.id, fileIds), eq(files.uploadedBy, userId), isNull(files.messageId)));
    }
    return created;
  });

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
  // Fan out notifications in the background; the sender does not wait for them.
  void notifyNewMessage(message);
  // Fetch the link preview in the background too, then update the message for everyone.
  if (previewUrl) {
    void ensureLinkPreview(previewUrl)
      .then(async (ok) => {
        if (!ok) return;
        const updated = await getMessageDTO(row.id);
        if (updated) await publish(channelTopic(channelId), { type: "message.updated", message: updated });
      })
      .catch((err) => console.error("link preview failed", err));
  }
  return { message, rootReplyCount };
}
