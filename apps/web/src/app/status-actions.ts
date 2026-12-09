"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { userPreferences } from "@huddle/db";
import { REACTION_EMOJI_SET } from "@huddle/shared/emoji";
import { MAX_STATUS_LENGTH, type PersonStatus } from "@huddle/shared/events";
import { AVAILABILITIES, MAX_OUT_OF_OFFICE_LENGTH } from "@huddle/shared/presence";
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
  showWhenMessaged: z.boolean().default(false),
});

type Result = { status?: PersonStatus; error?: string };

async function save(userId: string, values: Partial<typeof userPreferences.$inferInsert>) {
  await db
    .insert(userPreferences)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userPreferences.userId, set: values });
}

/** Sets (or, with no emoji and no text, clears) the status message shown next to your name. */
export async function setStatus(input: {
  emoji: string | null;
  text: string;
  expiresAt: string | null;
  showWhenMessaged?: boolean;
}): Promise<Result> {
  const me = await requireUser();
  const parsed = statusInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { emoji, text, expiresAt, showWhenMessaged } = parsed.data;
  const empty = !emoji && !text;
  await save(me.id, {
    statusEmoji: empty ? null : emoji,
    statusText: empty ? null : text,
    statusExpiresAt: empty ? null : expiresAt,
    statusShowWhenMessaged: empty ? false : showWhenMessaged,
  });
  return { status: await publishStatus(me.id) };
}

const availabilityInput = z.object({
  availability: z.enum(AVAILABILITIES).nullable(),
  until: future,
});

/**
 * Chooses Busy, Do not disturb, Be right back, Appear away or Appear offline until a time
 * (or until changed), or goes back to automatic (null). Do not disturb holds push
 * notifications and mention emails.
 */
export async function setAvailability(availability: string | null, until: string | null): Promise<Result> {
  const me = await requireUser();
  const parsed = availabilityInput.safeParse({ availability, until });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const chosen = parsed.data.availability;
  await save(me.id, { availability: chosen, availabilityUntil: chosen ? parsed.data.until : null });
  return { status: await publishStatus(me.id) };
}

const MAX_OOO_AHEAD_MS = 366 * 24 * 60 * 60_000;
const when = z
  .string()
  .nullable()
  .transform((v, ctx) => {
    if (v === null || v === "") return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date and time" });
      return z.NEVER;
    }
    return d;
  });

const outOfOfficeInput = z
  .object({
    enabled: z.boolean(),
    message: z
      .string()
      .trim()
      .max(MAX_OUT_OF_OFFICE_LENGTH, `Keep the message under ${MAX_OUT_OF_OFFICE_LENGTH} characters`),
    scheduled: z.boolean(),
    start: when,
    end: when,
  })
  .superRefine((v, ctx) => {
    if (!v.enabled || !v.scheduled) return;
    const now = Date.now();
    if (!v.start || !v.end) ctx.addIssue({ code: "custom", message: "Choose a start and end time" });
    else if (v.end <= v.start) ctx.addIssue({ code: "custom", message: "The end must be after the start" });
    else if (v.end.getTime() <= now) ctx.addIssue({ code: "custom", message: "The end time has already passed" });
    else if (v.end.getTime() > now + MAX_OOO_AHEAD_MS) ctx.addIssue({ code: "custom", message: "Choose an end within the next year" });
  });

/**
 * Out of office: shown to teammates instead of your availability, with your message in chats
 * with you and when they mention you. Either on until turned off, or only between two times.
 */
export async function setOutOfOffice(input: {
  enabled: boolean;
  message: string;
  scheduled: boolean;
  start: string | null;
  end: string | null;
}): Promise<Result> {
  const me = await requireUser();
  const parsed = outOfOfficeInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { enabled, message, scheduled, start, end } = parsed.data;
  // The message is kept when turning it off, so it's there next time.
  await save(me.id, {
    outOfOfficeEnabled: enabled,
    outOfOfficeMessage: message || null,
    outOfOfficeStart: enabled && scheduled ? start : null,
    outOfOfficeEnd: enabled && scheduled ? end : null,
  });
  return { status: await publishStatus(me.id) };
}

/** Your own out of office settings, for the form (including the saved message while it's off). */
export async function myOutOfOffice() {
  const me = await requireUser();
  const [row] = await db
    .select({
      enabled: userPreferences.outOfOfficeEnabled,
      message: userPreferences.outOfOfficeMessage,
      start: userPreferences.outOfOfficeStart,
      end: userPreferences.outOfOfficeEnd,
    })
    .from(userPreferences)
    .where(eq(userPreferences.userId, me.id))
    .limit(1);
  return {
    enabled: row?.enabled ?? false,
    message: row?.message ?? "",
    start: row?.start?.toISOString() ?? null,
    end: row?.end?.toISOString() ?? null,
  };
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
