import "server-only";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { files } from "@huddle/db";
import type { FileDTO } from "@huddle/shared/events";
import { db } from "./db";
import { removeFile } from "./storage";

export const toFileDTO = (f: { id: string; name: string; size: number; mimeType: string }): FileDTO => ({
  id: f.id,
  name: f.name,
  size: f.size,
  mimeType: f.mimeType,
});

/** Strips path parts and control characters from a client-supplied file name. */
export function sanitizeFileName(raw: string) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "").trim().slice(0, 200);
  return cleaned || "file";
}

/** Image types are only trusted when the bytes match; anything else is treated as opaque. */
export function sniffImageType(head: Buffer): string | null {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 6 && /^GIF8[79]a$/.test(head.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (head.length >= 12 && head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function filesForMessages(ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({ id: files.id, messageId: files.messageId, name: files.name, size: files.size, mimeType: files.mimeType })
    .from(files)
    .where(inArray(files.messageId, ids))
    .orderBy(files.createdAt);
}

/** Removes uploads that were never attached to a message and are older than a day. */
export async function cleanupOrphans(userId: string) {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const stale = await db
    .select({ id: files.id, storageKey: files.storageKey })
    .from(files)
    .where(and(eq(files.uploadedBy, userId), isNull(files.messageId), lt(files.createdAt, cutoff)));
  for (const f of stale) {
    await removeFile(f.storageKey);
    await db.delete(files).where(eq(files.id, f.id));
  }
}
