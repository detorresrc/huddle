import "server-only";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { eq, sql } from "drizzle-orm";
import { user, userAvatars } from "@huddle/db";
import { db } from "./db";
import { sniffImageType } from "./files";
import { readHead, removeFile, saveStream, TooLargeError } from "./storage";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export const avatarUrl = (userId: string, version: number) => `/api/users/${encodeURIComponent(userId)}/avatar?v=${version}`;

export class AvatarError extends Error {}

/** Stores a new profile picture, replacing (and deleting) the old one. Only real PNG/JPEG/GIF/WebP is accepted. */
export async function saveAvatar(userId: string, body: ReadableStream<Uint8Array>) {
  const key = randomUUID();
  try {
    await saveStream(key, Readable.fromWeb(body as import("node:stream/web").ReadableStream), MAX_AVATAR_BYTES);
  } catch (err) {
    if (err instanceof TooLargeError) throw new AvatarError("The picture is larger than 2 MB");
    throw err;
  }
  const mimeType = sniffImageType(await readHead(key));
  if (!mimeType) {
    await removeFile(key);
    throw new AvatarError("Use a PNG, JPEG, GIF or WebP image");
  }

  const now = new Date();
  const [previous] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId)).limit(1);
  await db.transaction(async (tx) => {
    await tx
      .insert(userAvatars)
      .values({ userId, storageKey: key, mimeType, updatedAt: now })
      .onConflictDoUpdate({ target: userAvatars.userId, set: { storageKey: key, mimeType, updatedAt: now } });
    await tx.update(user).set({ image: avatarUrl(userId, now.getTime()), updatedAt: now }).where(eq(user.id, userId));
  });
  if (previous) await removeFile(previous.storageKey).catch((e) => console.error("old avatar delete failed", e));
  return avatarUrl(userId, now.getTime());
}

export async function deleteAvatar(userId: string) {
  const [previous] = await db.delete(userAvatars).where(eq(userAvatars.userId, userId)).returning();
  await db.update(user).set({ image: null, updatedAt: new Date() }).where(eq(user.id, userId));
  if (previous) await removeFile(previous.storageKey).catch((e) => console.error("avatar delete failed", e));
}

/** True if the two users are the same person or share at least one team. */
export async function canSeeUser(viewerId: string, userId: string) {
  if (viewerId === userId) return true;
  const rows = await db.execute(sql`
    select 1 from team_members a join team_members b on a.team_id = b.team_id
    where a.user_id = ${viewerId} and b.user_id = ${userId} limit 1`);
  return [...rows].length > 0;
}
