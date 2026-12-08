"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { user, userPreferences } from "@huddle/db";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

export type ProfileState = { error?: string; saved?: boolean } | undefined;

const nameSchema = z.string().trim().min(1, "Enter your name").max(80, "Name is too long (max 80 characters)");

export async function updateName(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const me = await requireUser("/profile");
  const parsed = nameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await db.update(user).set({ name: parsed.data, updatedAt: new Date() }).where(eq(user.id, me.id));
  // Names appear in every team's sidebar and messages.
  revalidatePath("/", "layout");
  return { saved: true };
}

/** Turns "you were mentioned" emails on or off for the current user. */
export async function updateEmailPreferences(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const me = await requireUser();
  const emailMentions = formData.get("emailMentions") === "on";
  await db
    .insert(userPreferences)
    .values({ userId: me.id, emailMentions })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { emailMentions } });
  revalidatePath("/profile");
  return { saved: true };
}
