import { z } from "zod";
import { createJoinToken, livekitPublicUrl } from "@/lib/livekit";
import { getJoinableMeeting, isMeetingHost, joinBlockedReason } from "@/lib/meetings";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) return Response.json({ error: "not found" }, { status: 404 });
  const found = await getJoinableMeeting(session.user.id, meetingId);
  if (!found) return Response.json({ error: "not found" }, { status: 404 });

  const blocked = joinBlockedReason(found.meeting);
  if (blocked) return Response.json({ error: blocked }, { status: 410 });

  // The display name is set by the server, so a client can't join as someone else.
  const token = await createJoinToken(session.user, found.meeting.roomName);
  return Response.json(
    { token, url: livekitPublicUrl(), isHost: isMeetingHost(session.user.id, found) },
    { headers: { "cache-control": "no-store" } },
  );
}
