import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { files } from "@huddle/db";
import { db } from "./db";
import { filePath, saveBuffer } from "./storage";

/** Long edge of a thumbnail: sharp on a phone at 2x for the ~320 px wide chat preview. */
const THUMB_EDGE = 800;
/** Photos smaller than this (bytes) are shown as they are. */
const SMALL_ENOUGH = 150 * 1024;

type Sharp = typeof import("sharp").default;
let sharpModule: Promise<Sharp | null> | undefined;

/** sharp is loaded on first use. If it can't load on this machine, photos are shown full size. */
function loadSharp() {
  sharpModule ??= import("sharp")
    .then((m) => m.default)
    .catch((err) => {
      console.error(JSON.stringify({ level: "error", time: new Date().toISOString(), where: "thumbnails", message: `sharp unavailable: ${String(err)}` }));
      return null;
    });
  return sharpModule;
}

export type ImageInfo = { width: number; height: number; thumbKey: string | null };

/**
 * Reads a photo's size and, when worth it, writes a WebP thumbnail next to it (rotated upright,
 * without location or camera data). GIFs keep their animation, so they get no thumbnail.
 * Returns null when the image can't be read.
 */
export async function makeThumbnail(storageKey: string, mimeType: string, size: number): Promise<ImageInfo | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    const source = filePath(storageKey);
    const meta = await sharp(source).metadata();
    if (!meta.width || !meta.height) return null;
    // EXIF orientations 5–8 are rotated by 90°, so width and height swap once upright.
    const turned = (meta.orientation ?? 1) >= 5;
    const width = turned ? meta.height : meta.width;
    const height = turned ? meta.width : meta.height;

    const skip = mimeType === "image/gif" || (size <= SMALL_ENOUGH && Math.max(width, height) <= THUMB_EDGE);
    if (skip) return { width, height, thumbKey: null };

    const thumb = await sharp(source)
      .rotate()
      .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    const thumbKey = randomUUID();
    await saveBuffer(thumbKey, thumb);
    return { width, height, thumbKey };
  } catch (err) {
    console.error(JSON.stringify({ level: "error", time: new Date().toISOString(), where: "thumbnails", message: String(err), storageKey }));
    return null;
  }
}

const inFlight = new Map<string, Promise<string | null>>();

/** For photos uploaded before thumbnails existed: makes one on first view, once. */
export function ensureThumbnail(file: { id: string; storageKey: string; mimeType: string; size: number }) {
  let job = inFlight.get(file.id);
  if (!job) {
    job = (async () => {
      const info = await makeThumbnail(file.storageKey, file.mimeType, file.size);
      if (!info) return null;
      await db.update(files).set({ width: info.width, height: info.height, thumbKey: info.thumbKey }).where(eq(files.id, file.id));
      return info.thumbKey;
    })().finally(() => inFlight.delete(file.id));
    inFlight.set(file.id, job);
  }
  return job;
}
