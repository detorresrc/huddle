import "server-only";
import { and, desc, eq, inArray, isNull, lt, notInArray } from "drizzle-orm";
import { files, messages, user } from "@huddle/db";
import { INLINE_IMAGE_TYPES, type FileDTO } from "@huddle/shared/events";
import { db } from "./db";
import { removeFile } from "./storage";

export const toFileDTO = (f: {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
}): FileDTO => ({
  id: f.id,
  name: f.name,
  size: f.size,
  mimeType: f.mimeType,
  width: f.width ?? null,
  height: f.height ?? null,
  durationMs: f.durationMs ?? null,
});

/** Audio types are only trusted when the bytes match, like images. */
export function sniffAudioType(head: Buffer): string | null {
  if (head.length >= 4 && head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "audio/webm"; // Matroska/WebM (Chrome, Firefox)
  if (head.length >= 4 && head.subarray(0, 4).toString("latin1") === "OggS") return "audio/ogg";
  if (head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp") return "audio/mp4"; // Safari records MP4/AAC
  if (head.length >= 3 && (head.subarray(0, 3).toString("latin1") === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))) return "audio/mpeg";
  return null;
}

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
    .select({
      id: files.id,
      messageId: files.messageId,
      name: files.name,
      size: files.size,
      mimeType: files.mimeType,
      width: files.width,
      height: files.height,
      durationMs: files.durationMs,
    })
    .from(files)
    .where(inArray(files.messageId, ids))
    .orderBy(files.createdAt);
}

/** Removes uploads that were never attached to a message and are older than a day. */
export async function cleanupOrphans(userId: string) {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const stale = await db
    .select({ id: files.id, storageKey: files.storageKey, thumbKey: files.thumbKey })
    .from(files)
    .where(and(eq(files.uploadedBy, userId), isNull(files.messageId), lt(files.createdAt, cutoff)));
  for (const f of stale) {
    await removeFile(f.storageKey);
    if (f.thumbKey) await removeFile(f.thumbKey);
    await db.delete(files).where(eq(files.id, f.id));
  }
}

export const MEDIA_PAGE = 60;

/**
 * Files shared in a channel (attached to messages that still exist), newest first.
 * `kind` picks photos, or everything else. `before` pages back by upload time.
 */
export async function channelMedia(channelId: string, kind: "photos" | "files", before?: Date) {
  const rows = await db
    .select({
      id: files.id,
      name: files.name,
      size: files.size,
      mimeType: files.mimeType,
      width: files.width,
      height: files.height,
      durationMs: files.durationMs,
      createdAt: files.createdAt,
      messageId: files.messageId,
      authorName: user.name,
    })
    .from(files)
    .innerJoin(messages, and(eq(messages.id, files.messageId), isNull(messages.deletedAt)))
    .innerJoin(user, eq(user.id, files.uploadedBy))
    .where(
      and(
        eq(files.channelId, channelId),
        kind === "photos" ? inArray(files.mimeType, [...INLINE_IMAGE_TYPES]) : notInArray(files.mimeType, [...INLINE_IMAGE_TYPES]),
        before ? lt(files.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(files.createdAt))
    .limit(MEDIA_PAGE + 1);
  return {
    items: rows.slice(0, MEDIA_PAGE).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    more: rows.length > MEDIA_PAGE,
  };
}
