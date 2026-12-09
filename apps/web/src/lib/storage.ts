import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, open, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform, type Readable } from "node:stream";

/**
 * File storage on local disk. Keys are random UUIDs chosen by the server, never
 * user input, so a key cannot escape the upload directory.
 */
// A fixed folder under the working directory ("uploads") keeps build-time file tracing narrow.
// The standalone server runs from apps/web, so in Docker this is /app/apps/web/uploads (the uploads volume);
// in development it is apps/web/uploads (git-ignored).
const UPLOAD_ROOT = path.join(process.cwd(), "uploads");
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function filePath(key: string) {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  return path.join(UPLOAD_ROOT, key.slice(0, 2), key);
}

export const maxUploadBytes = () => Math.max(1, Number(process.env.MAX_UPLOAD_MB ?? 25)) * 1024 * 1024;

export class TooLargeError extends Error {}

/** Streams `source` to disk. Deletes the partial file and throws TooLargeError past `maxBytes`. */
export async function saveStream(key: string, source: Readable, maxBytes: number): Promise<number> {
  const target = filePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  let size = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) cb(new TooLargeError());
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(source, limiter, createWriteStream(target, { flags: "wx" }));
  } catch (err) {
    await rm(target, { force: true });
    throw err;
  }
  return size;
}

/** Reads a stored file, or the inclusive byte range `start`–`end` of it. */
export function readStream(key: string, range?: { start: number; end: number }) {
  return createReadStream(filePath(key), range);
}

/** Writes a small generated file (e.g. a thumbnail). */
export async function saveBuffer(key: string, data: Buffer) {
  const target = filePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data, { flag: "wx" });
}

/** Copies a stored file to a new key (forwarding keeps each message's files separate). */
export async function copyStored(fromKey: string, toKey: string) {
  const target = filePath(toKey);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(filePath(fromKey), target);
}

export async function fileSize(key: string) {
  return (await stat(filePath(key))).size;
}

export async function fileExists(key: string) {
  try {
    return (await stat(filePath(key))).isFile();
  } catch {
    return false;
  }
}

export async function readHead(key: string, bytes = 16): Promise<Buffer> {
  const handle = await open(filePath(key), "r");
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function removeFile(key: string) {
  await rm(filePath(key), { force: true });
}
