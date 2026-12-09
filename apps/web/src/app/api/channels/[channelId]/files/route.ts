import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { z } from "zod";
import { canAccessChannel, files } from "@huddle/db";
import { ARCHIVED_ERROR, isArchived } from "@/lib/channels";
import { db } from "@/lib/db";
import { INLINE_IMAGE_TYPES, MAX_VOICE_SECONDS } from "@huddle/shared/events";
import { cleanupOrphans, sanitizeFileName, sniffAudioType, sniffImageType, toFileDTO } from "@/lib/files";
import { makeThumbnail } from "@/lib/thumbnails";
import { hit, tooFast } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { maxUploadBytes, readHead, removeFile, saveStream, TooLargeError } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * Uploads one file. The request body is the raw file; the name is sent in the
 * `x-file-name` header (URI-encoded). The file stays unattached until a message uses it.
 */
export async function POST(req: Request, { params }: { params: Promise<{ channelId: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { channelId } = await params;
  if (!z.uuid().safeParse(channelId).success || !(await canAccessChannel(db, session.user.id, channelId))) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  if (await isArchived(channelId)) return Response.json({ error: ARCHIVED_ERROR }, { status: 409 });

  const allowed = hit("upload", session.user.id);
  if (!allowed.ok) {
    return Response.json(
      { error: tooFast("uploading files", allowed.retryAfterMs) },
      { status: 429, headers: { "retry-after": String(Math.ceil(allowed.retryAfterMs / 1000)) } },
    );
  }

  const max = maxUploadBytes();
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > max) return Response.json({ error: `File is larger than ${max / 1024 / 1024} MB` }, { status: 413 });
  if (!req.body) return Response.json({ error: "empty upload" }, { status: 400 });

  let name: string;
  try {
    name = sanitizeFileName(decodeURIComponent(req.headers.get("x-file-name") ?? ""));
  } catch {
    return Response.json({ error: "invalid file name" }, { status: 400 });
  }

  const key = randomUUID();
  let size: number;
  try {
    size = await saveStream(key, Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), max);
  } catch (err) {
    if (err instanceof TooLargeError) {
      return Response.json({ error: `File is larger than ${max / 1024 / 1024} MB` }, { status: 413 });
    }
    console.error("upload failed", err);
    return Response.json({ error: "upload failed" }, { status: 500 });
  }
  if (size === 0) {
    await removeFile(key);
    return Response.json({ error: "empty file" }, { status: 400 });
  }

  // Trust an image or audio type only if the content matches it.
  const claimed = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const head = await readHead(key);
  const sniffed = sniffImageType(head) ?? sniffAudioType(head);
  const mimeType =
    sniffed ?? (claimed.startsWith("image/") || claimed.startsWith("audio/") || !claimed ? "application/octet-stream" : claimed.slice(0, 100));

  // Voice messages: the recorder knows the length (recorded WebM files often don't say).
  const rawDuration = Number(req.headers.get("x-duration-ms"));
  const durationMs =
    mimeType.startsWith("audio/") && Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.min(Math.round(rawDuration), MAX_VOICE_SECONDS * 1000)
      : null;

  // Photos: their size, and a thumbnail for the chat view.
  const image = (INLINE_IMAGE_TYPES as readonly string[]).includes(mimeType) ? await makeThumbnail(key, mimeType, size) : null;

  const [row] = await db
    .insert(files)
    .values({
      storageKey: key,
      name,
      mimeType,
      size,
      uploadedBy: session.user.id,
      channelId,
      durationMs,
      width: image?.width ?? null,
      height: image?.height ?? null,
      thumbKey: image?.thumbKey ?? null,
    })
    .returning();

  void cleanupOrphans(session.user.id).catch((e) => console.error("orphan cleanup failed", e));
  return Response.json({ file: toFileDTO(row) }, { status: 201 });
}
