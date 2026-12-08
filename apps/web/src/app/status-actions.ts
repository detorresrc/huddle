"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { userPreferences } from "@huddle/db";
import { REACTION_EMOJI_SET } from "@huddle/shared/emoji";
import { MAX_STATUS_LENGTH, type PersonStatus } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { isValidZone } from "@/lib/recurrence";
import { parseClock } from "@/lib/quiet";
import { publishStatus } from "@/lib/status";
import { requireUser } from "@/lib/session";

const MAX_AHEAD_MS = 31 * 24 * 60 * 60_000;

/** An ISO time in the future, at most a month ahead; null for "never". */
const future = z
  .string()
  .nullable()
  .transform((v, ctx) => {
    if (v === null) return null;
    const d = new Date(v);
    const now = Date.now();
    if (Number.isNaN(d.getTime()) || d.getTime() <= now || d.getTime() > now + MAX_AHEAD_MS) {
      ctx.addIssue({ code: "custom", message: "Choose a time within the next month" });
      return z.NEVER;
    }
    return d;
  });

const statusInput = z.object({
  emoji: z
    .string()
    .nullable()
    .refine((e) => e === null || REACTION_EMOJI_SET.has(e), "Pick an emoji from the list"),
  text: z
    .string()
    .trim()
    .max(MAX_STATUS_LENGTH, `Keep it under ${MAX_STATUS_LENGTH} characters`)
    .transform((t) => t.replace(/\s+/g, " ") || null),
  expiresAt: future,
});

type Result = { status?: PersonStatus; error?: string };

async function save(userId: string, values: Partial<typeof userPreferences.$inferInsert>) {
  await db
    .insert(userPreferences)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userPreferences.userId, set: values });
}

/** Sets (or, with no emoji and no text, clears) the status shown next to your name. */
export async function setStatus(input: { emoji: string | null; text: string; expiresAt: string | null }): Promise<Result> {
  const me = await requireUser();
  const parsed = statusInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { emoji, text, expiresAt } = parsed.data;
  const empty = !emoji && !text;
  await save(me.id, { statusEmoji: empty ? null : emoji, statusText: empty ? null : text, statusExpiresAt: empty ? null : expiresAt });
  return { status: await publishStatus(me.id) };
}

/** Pauses notifications until a time, or resumes them (null). */
export async function setDoNotDisturb(until: string | null): Promise<Result> {
  const me = await requireUser();
  const parsed = future.safeParse(until);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await save(me.id, { dndUntil: parsed.data });
  return { status: await publishStatus(me.id) };
}

export type QuietState = { error?: string; saved?: boolean } | undefined;

/** Daily quiet hours in your time zone: no push notifications. Empty times turn them off. */
export async function setQuietHours(_prev: QuietState, formData: FormData): Promise<QuietState> {
  const me = await requireUser();
  const on = formData.get("quietEnabled") === "on";
  const start = parseClock(String(formData.get("quietStart") ?? ""));
  const end = parseClock(String(formData.get("quietEnd") ?? ""));
  const zone = String(formData.get("timeZone") ?? "UTC");
  if (on && (start === null || end === null)) return { error: "Enter a start and end time" };
  if (on && start === end) return { error: "The start and end time must be different" };
  if (!isValidZone(zone)) return { error: "Unknown time zone" };
  await save(me.id, { quietStart: on ? start : null, quietEnd: on ? end : null, timeZone: zone });
  revalidatePath("/profile");
  return { saved: true };
}
