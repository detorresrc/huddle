import { Readable } from "node:stream";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { canAccessChannel, files } from "@huddle/db";
import { INLINE_IMAGE_TYPES } from "@huddle/shared/events";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { fileExists, readStream, removeFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

async function load(fileId: string) {
  if (!z.uuid().safeParse(fileId).success) return null;
  const [row] = await db.select().from(files).where(eq(files.id, fileId)).limit(1);
  return row ?? null;
}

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

  const inline =
    new URL(req.url).searchParams.get("download") !== "1" &&
    (INLINE_IMAGE_TYPES as readonly string[]).includes(file.mimeType);
  const encodedName = encodeURIComponent(file.name);

  return new Response(Readable.toWeb(readStream(file.storageKey)) as ReadableStream, {
    headers: {
      "content-type": inline ? file.mimeType : "application/octet-stream",
      "content-length": String(file.size),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodedName}`,
      "x-content-type-options": "nosniff",
      // Uploaded content never gets to run scripts or load resources on our origin.
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, max-age=3600",
    },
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
    .returning({ storageKey: files.storageKey });
  if (!row) return new Response("Not found", { status: 404 });
  await removeFile(row.storageKey);
  return new Response(null, { status: 204 });
}
