import { AvatarError, deleteAvatar, MAX_AVATAR_BYTES, saveAvatar } from "@/lib/avatars";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Upload a new profile picture. The request body is the image file. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_AVATAR_BYTES) {
    return Response.json({ error: "The picture is larger than 2 MB" }, { status: 413 });
  }
  if (!req.body) return Response.json({ error: "No picture was sent" }, { status: 400 });
  try {
    const image = await saveAvatar(session.user.id, req.body);
    return Response.json({ image });
  } catch (err) {
    if (err instanceof AvatarError) return Response.json({ error: err.message }, { status: 400 });
    console.error("avatar upload failed", err);
    return Response.json({ error: "Upload failed" }, { status: 500 });
  }
}

export async function DELETE() {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  await deleteAvatar(session.user.id);
  return new Response(null, { status: 204 });
}
