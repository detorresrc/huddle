import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { messages } from "@huddle/db";
import { channelTopic, MAX_MESSAGE_LENGTH, type MessageDTO } from "@huddle/shared/events";
import { db } from "./db";
import { getMessageDTO } from "./messages";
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
): Promise<PostResult> {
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
    .values({ channelId, authorId: userId, body: text, threadRootId: threadRootId ?? null })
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
  // Fan out notifications in the background; the sender does not wait for them.
  void notifyNewMessage(message);
  return { message, rootReplyCount };
}
