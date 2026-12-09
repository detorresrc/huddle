"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, channelMembers, channels, notifications } from "@huddle/db";
import { channelTopic } from "@huddle/shared/events";
import { publish } from "@/lib/realtime";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

/** Marks everything in the channel as read for the current user. */
export async function markChannelRead(channelId: string) {
  const user = await requireUser();
  if (!z.uuid().safeParse(channelId).success || !(await canAccessChannel(db, user.id, channelId))) return;
  const now = new Date();
  await db
    .insert(channelMembers)
    .values({ channelId, userId: user.id, lastReadAt: now })
    .onConflictDoUpdate({
      target: [channelMembers.channelId, channelMembers.userId],
      set: { lastReadAt: now },
    });
  // One-to-one DMs show "Seen" to the other person.
  const [ch] = await db.select({ type: channels.type, name: channels.name }).from(channels).where(eq(channels.id, channelId)).limit(1);
  if (ch?.type === "dm" && !ch.name.startsWith("gdm_")) {
    await publish(channelTopic(channelId), { type: "message.read", userId: user.id, at: now.toISOString() });
  }
}

export async function markAllActivityRead() {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
}
