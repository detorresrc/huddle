import { Readable } from "node:stream";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, files } from "@huddle/db";
import { INLINE_AUDIO_TYPES, INLINE_IMAGE_TYPES } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { fileExists, fileSize, readStream, removeFile } from "@/lib/storage";
import { ensureThumbnail } from "@/lib/thumbnails";

export const dynamic = "force-dynamic";

async function load(fileId: string) {
  if (!z.uuid().safeParse(fileId).success) return null;
  const [row] = await db.select().from(files).where(eq(files.id, fileId)).limit(1);
  return row ?? null;
}

/** Parses a single `bytes=start-end` range. Returns null for none or anything unsupported. */
function parseRange(header: string | null, size: number) {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    // The last N bytes.
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : "unsatisfiable";
}

/**
 * Serves an upload to people who can see it. `?variant=thumb` serves a photo's smaller copy
 * (made on first request for older photos). Photos and audio display in the page; everything
 * else downloads. Byte ranges are supported, which Safari needs to play audio.
 */
export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const file = await load((await params).fileId);
  if (!file || !file.channelId) return new Response("Not found", { status: 404 });

  // Unattached uploads are visible only to the uploader; attached ones to anyone in the channel.
  const allowed = file.messageId
    ? await canAccessChannel(db, session.user.id, file.channelId)
    : file.uploadedBy === session.user.id;
  if (!allowed || !(await fileExists(file.storageKey))) return new Response("Not found", { status: 404 });

  const url = new URL(req.url);
  const isImage = (INLINE_IMAGE_TYPES as readonly string[]).includes(file.mimeType);
  const isAudio = (INLINE_AUDIO_TYPES as readonly string[]).includes(file.mimeType);
  const common = {
    "x-content-type-options": "nosniff",
    // Uploaded content never gets to run scripts or load resources on our origin.
    "content-security-policy": "default-src 'none'; sandbox",
    "cache-control": "private, max-age=86400",
  };

  if (url.searchParams.get("variant") === "thumb" && isImage) {
    const thumbKey = file.thumbKey ?? (file.width ? null : await ensureThumbnail(file));
    if (thumbKey && (await fileExists(thumbKey))) {
      return new Response(Readable.toWeb(readStream(thumbKey)) as ReadableStream, {
        headers: { ...common, "content-type": "image/webp", "content-length": String(await fileSize(thumbKey)) },
      });
    }
    // Small photos and GIFs have no thumbnail: the original is the thumbnail.
  }

  const inline = url.searchParams.get("download") !== "1" && (isImage || isAudio);
  const encodedName = encodeURIComponent(file.name);
  const headers: Record<string, string> = {
    ...common,
    "content-type": inline ? file.mimeType : "application/octet-stream",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodedName}`,
    "accept-ranges": "bytes",
  };

  const range = parseRange(req.headers.get("range"), file.size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${file.size}` } });
  }
  if (range) {
    return new Response(Readable.toWeb(readStream(file.storageKey, range)) as ReadableStream, {
      status: 206,
      headers: { ...headers, "content-length": String(range.end - range.start + 1), "content-range": `bytes ${range.start}-${range.end}/${file.size}` },
    });
  }
  return new Response(Readable.toWeb(readStream(file.storageKey)) as ReadableStream, {
    headers: { ...headers, "content-length": String(file.size) },
  });
}

/** Lets the uploader discard an upload that has not been attached to a message. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const fileId = (await params).fileId;
  if (!z.uuid().safeParse(fileId).success) return new Response("Not found", { status: 404 });

  const [row] = await db
    .delete(files)
    .where(and(eq(files.id, fileId), eq(files.uploadedBy, session.user.id), isNull(files.messageId)))
    .returning({ storageKey: files.storageKey, thumbKey: files.thumbKey });
  if (!row) return new Response("Not found", { status: 404 });
  await removeFile(row.storageKey);
  if (row.thumbKey) await removeFile(row.thumbKey);
  return new Response(null, { status: 204 });
}
