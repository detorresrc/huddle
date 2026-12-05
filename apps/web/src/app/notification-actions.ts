"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, channelMembers, notifications } from "@huddle/db";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

/** Marks everything in the channel as read for the current user. */
export async function markChannelRead(channelId: string) {
  const user = await requireUser();
  if (!z.uuid().safeParse(channelId).success || !(await canAccessChannel(db, user.id, channelId))) return;
  await db
    .insert(channelMembers)
    .values({ channelId, userId: user.id, lastReadAt: new Date() })
    .onConflictDoUpdate({
      target: [channelMembers.channelId, channelMembers.userId],
      set: { lastReadAt: new Date() },
    });
}

export async function markAllActivityRead() {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
}
