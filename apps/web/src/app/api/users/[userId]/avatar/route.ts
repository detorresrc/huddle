import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { userAvatars } from "@huddle/db";
import { canSeeUser } from "@/lib/avatars";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { fileExists, readStream } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** A user's profile picture, visible to people who share a team with them. */
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { userId } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId) || !(await canSeeUser(session.user.id, userId))) {
    return new Response("Not found", { status: 404 });
  }
  const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId)).limit(1);
  if (!row || !(await fileExists(row.storageKey))) return new Response("Not found", { status: 404 });

  return new Response(Readable.toWeb(readStream(row.storageKey)) as ReadableStream, {
    headers: {
      "content-type": row.mimeType,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      // The URL carries a version (?v=), so a new picture gets a new URL.
      "cache-control": "private, max-age=86400",
    },
  });
}
