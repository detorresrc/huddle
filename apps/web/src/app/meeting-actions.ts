"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canAccessChannel, channels, meetings } from "@huddle/db";
import { db } from "@/lib/db";
import { postMessage } from "@/lib/post-message";
import { requireUser } from "@/lib/session";

/** Starts an instant meeting in a channel, announces it there, and sends the host to the room. */
export async function startMeeting(channelId: string) {
  const user = await requireUser();
  if (!z.uuid().safeParse(channelId).success || !(await canAccessChannel(db, user.id, channelId))) {
    throw new Error("Not found");
  }
  const [channel] = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1);
  if (channel.archivedAt) throw new Error("This channel is archived");

  const [meeting] = await db
    .insert(meetings)
    .values({
      teamId: channel.teamId,
      channelId,
      title: channel.type === "dm" ? "Direct call" : `#${channel.name} meeting`,
      roomName: `huddle-${randomUUID()}`,
      createdBy: user.id,
    })
    .returning({ id: meetings.id });

  await postMessage(user.id, channelId, `${user.name} started a meeting. Join: /m/${meeting.id}`);
  redirect(`/m/${meeting.id}`);
}
