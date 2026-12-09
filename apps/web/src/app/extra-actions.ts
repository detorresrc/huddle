"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, channels, files, messages, pollVotes, polls, reminders } from "@huddle/db";
import { channelTopic, MAX_MESSAGE_LENGTH, MAX_POLL_OPTION_LENGTH, MAX_POLL_OPTIONS, type MessageDTO } from "@huddle/shared/events";
import { ARCHIVED_ERROR, isArchived, listDms, listSidebarChannels } from "@/lib/channels";
import { db } from "@/lib/db";
import { getMessageDTO } from "@/lib/messages";
import { isTeamModerator } from "@/lib/message-edits";
import { postMessage, type PostResult } from "@/lib/post-message";
import { hit, tooFast } from "@/lib/rate-limit";
import { publish } from "@/lib/realtime";
import { MAX_REMINDERS } from "@/lib/reminders-list";
import { getMembership, requireUser } from "@/lib/session";
import { copyStored } from "@/lib/storage";

const uuid = z.uuid();

async function canRead(userId: string, channelId: string) {
  return uuid.safeParse(channelId).success && (await canAccessChannel(db, userId, channelId));
}

async function liveMessage(channelId: string, messageId: string) {
  if (!uuid.safeParse(messageId).success) return null;
  const [m] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .limit(1);
  return m ?? null;
}

async function broadcast(channelId: string, messageId: string) {
  const dto = await getMessageDTO(messageId);
  if (dto) await publish(channelTopic(channelId), { type: "message.updated", message: dto });
  return dto;
}

/* ---------------------------------------------------------------- polls */

const pollSchema = z.object({
  question: z.string().trim().min(1, "Ask a question").max(300, "Keep the question under 300 characters"),
  options: z
    .array(z.string().trim().max(MAX_POLL_OPTION_LENGTH, `Keep each option under ${MAX_POLL_OPTION_LENGTH} characters`))
    .transform((list) => list.filter(Boolean))
    .refine((list) => list.length >= 2, "Add at least two options")
    .refine((list) => list.length <= MAX_POLL_OPTIONS, `Up to ${MAX_POLL_OPTIONS} options`)
    .refine((list) => new Set(list.map((o) => o.toLowerCase())).size === list.length, "Each option must be different"),
  multiple: z.boolean(),
});

export async function createPoll(channelId: string, input: { question: string; options: string[]; multiple: boolean }): Promise<PostResult> {
  const user = await requireUser();
  if (!(await canRead(user.id, channelId))) return { error: "Not found" };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  const parsed = pollSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const allowed = hit("message", user.id);
  if (!allowed.ok) return { error: tooFast("sending messages", allowed.retryAfterMs) };
  const { question, options, multiple } = parsed.data;
  return postMessage(user.id, channelId, question, null, [], "poll", {
    poll: { options: options.map((text) => ({ id: randomUUID().slice(0, 8), text })), multiple },
  });
}

/** Votes for an option, or takes the vote back. Single-choice polls move the vote. */
export async function votePoll(channelId: string, messageId: string, optionId: string): Promise<{ message?: MessageDTO; error?: string }> {
  const user = await requireUser();
  if (!(await canRead(user.id, channelId))) return { error: "Not found" };
  if (await isArchived(channelId)) return { error: ARCHIVED_ERROR };
  const allowed = hit("reaction", user.id);
  if (!allowed.ok) return { error: tooFast("voting", allowed.retryAfterMs) };
  const msg = await liveMessage(channelId, messageId);
  const [poll] = msg ? await db.select().from(polls).where(eq(polls.messageId, messageId)).limit(1) : [];
  if (!poll) return { error: "This poll no longer exists" };
  if (poll.closedAt) return { error: "This poll is closed" };
  if (!poll.options.some((o) => o.id === optionId)) return { error: "Unknown option" };

  await db.transaction(async (tx) => {
    const mine = and(eq(pollVotes.messageId, messageId), eq(pollVotes.userId, user.id));
    const removed = await tx.delete(pollVotes).where(and(mine, eq(pollVotes.optionId, optionId))).returning();
    if (removed.length) return; // tapped their own vote: take it back
    if (!poll.multiple) await tx.delete(pollVotes).where(mine);
    await tx.insert(pollVotes).values({ messageId, userId: user.id, optionId }).onConflictDoNothing();
  });
  const message = await broadcast(channelId, messageId);
  return { message: message ?? undefined };
}

/** The poll's author, or a team owner/admin, closes it: results stay, voting stops. */
export async function closePoll(channelId: string, messageId: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await canRead(user.id, channelId))) return { error: "Not found" };
  const msg = await liveMessage(channelId, messageId);
  if (!msg || msg.kind !== "poll") return { error: "This poll no longer exists" };
  if (msg.authorId !== user.id && !(await isTeamModerator(user.id, channelId))) return { error: "Only the person who asked can close this poll" };
  await db.update(polls).set({ closedAt: new Date() }).where(eq(polls.messageId, messageId));
  await broadcast(channelId, messageId);
  return {};
}

/* ---------------------------------------------------------------- forwarding */

/** Conversations the person can forward to in this team (open channels and their DMs). */
export async function forwardTargets(slug: string) {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) return [];
  const [list, dms] = await Promise.all([listSidebarChannels(membership.team.id, user.id), listDms(membership.team.id, user.id)]);
  return [
    ...list.map((c) => ({ id: c.id, label: `#${c.name}`, kind: c.type as string })),
    ...dms.map((d) => ({ id: d.id, label: d.partnerName, kind: d.isGroup ? "group" : "dm" })),
  ];
}

/**
 * Posts a copy of a message in another conversation of the same team, with an optional
 * comment. Files are copied, so deleting the original doesn't remove them from the copy.
 */
export async function forwardMessage(
  fromChannelId: string,
  messageId: string,
  toChannelId: string,
  comment: string,
): Promise<{ ok?: true; error?: string }> {
  const user = await requireUser();
  if (!(await canRead(user.id, fromChannelId)) || !(await canRead(user.id, toChannelId))) return { error: "Not found" };
  if (await isArchived(toChannelId)) return { error: ARCHIVED_ERROR };
  const [from, to] = await Promise.all(
    [fromChannelId, toChannelId].map(async (id) => (await db.select({ teamId: channels.teamId }).from(channels).where(eq(channels.id, id)).limit(1))[0]),
  );
  if (!from || !to || from.teamId !== to.teamId) return { error: "You can only forward within the same team" };
  const allowed = hit("message", user.id);
  if (!allowed.ok) return { error: tooFast("sending messages", allowed.retryAfterMs) };

  const original = await getMessageDTO(messageId);
  if (!original || original.channelId !== fromChannelId || original.deleted) return { error: "This message no longer exists" };
  if (original.kind !== "text") return { error: "Buzzes and polls can't be forwarded" };

  const note = comment.trim();
  if (note.length > MAX_MESSAGE_LENGTH) return { error: "Your comment is too long" };
  if (note) {
    const res = await postMessage(user.id, toChannelId, note, null, [], "text");
    if (res.error) return { error: res.error };
  }

  // Copy the files on disk so each message owns its own.
  const sourceRows = original.files.length
    ? await db.select().from(files).where(inArray(files.id, original.files.map((f) => f.id)))
    : [];
  const prepared: (typeof files.$inferInsert)[] = [];
  for (const f of sourceRows) {
    const storageKey = randomUUID();
    await copyStored(f.storageKey, storageKey);
    let thumbKey: string | null = null;
    if (f.thumbKey) {
      thumbKey = randomUUID();
      await copyStored(f.thumbKey, thumbKey).catch(() => (thumbKey = null));
    }
    prepared.push({
      storageKey,
      thumbKey,
      name: f.name,
      mimeType: f.mimeType,
      size: f.size,
      width: f.width,
      height: f.height,
      durationMs: f.durationMs,
      uploadedBy: user.id,
    });
  }
  const res = await postMessage(user.id, toChannelId, original.body, null, [], "text", {
    forwardedFromName: original.forwardedFromName ?? original.authorName,
    preparedFiles: prepared,
  });
  return res.error ? { error: res.error } : { ok: true };
}

/* ---------------------------------------------------------------- reminders */


export async function remindMe(channelId: string, messageId: string, at: string): Promise<{ ok?: true; error?: string }> {
  const user = await requireUser();
  if (!(await canRead(user.id, channelId))) return { error: "Not found" };
  if (!(await liveMessage(channelId, messageId))) return { error: "This message no longer exists" };
  const when = new Date(at);
  const now = Date.now();
  if (Number.isNaN(when.getTime()) || when.getTime() < now + 30_000 || when.getTime() > now + 366 * 86_400_000) {
    return { error: "Choose a time in the next year" };
  }
  const pending = await db
    .select({ id: reminders.id })
    .from(reminders)
    .where(and(eq(reminders.userId, user.id), isNull(reminders.sentAt)));
  if (pending.length >= MAX_REMINDERS) return { error: `You can have up to ${MAX_REMINDERS} reminders. Cancel some on the Saved page.` };
  await db.insert(reminders).values({ userId: user.id, messageId, remindAt: when });
  return { ok: true };
}

export async function cancelReminder(id: string): Promise<{ ok?: true }> {
  const user = await requireUser();
  if (!uuid.safeParse(id).success) return {};
  await db.delete(reminders).where(and(eq(reminders.id, id), eq(reminders.userId, user.id)));
  return { ok: true };
}
