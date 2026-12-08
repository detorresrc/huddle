import { z } from "zod";
import { createJoinToken, livekitPublicUrl } from "@/lib/livekit";
import { checkIn, usesWaitingRoom } from "@/lib/lobby";
import { getJoinableMeeting, isMeetingHost, joinBlockedReason } from "@/lib/meetings";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ askAgain: z.boolean().optional() }).catch({});

/**
 * Gives a LiveKit token to someone allowed in. With a waiting room, people who aren't hosts get
 * `202 {status: "waiting"}` until a host admits them (the page asks again every few seconds), or
 * `403 {status: "denied"}` if a host turned them away. LiveKit only accepts tokens from here, so
 * this is the gate.
 */
export async function POST(req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) return Response.json({ error: "not found" }, { status: 404 });
  const found = await getJoinableMeeting(session.user.id, meetingId);
  if (!found) return Response.json({ error: "not found" }, { status: 404 });

  const blocked = joinBlockedReason(found.meeting);
  if (blocked) return Response.json({ error: blocked }, { status: 410 });

  const noStore = { "cache-control": "no-store" };
  const isHost = isMeetingHost(session.user.id, found);
  const waitingRoom = usesWaitingRoom(found.meeting);
  if (waitingRoom && !isHost) {
    const { askAgain } = bodySchema.parse(await req.json().catch(() => ({})));
    const state = await checkIn(meetingId, session.user.id, { askAgain: !!askAgain });
    if (state === "waiting") return Response.json({ status: "waiting" }, { status: 202, headers: noStore });
    if (state === "denied") {
      return Response.json({ status: "denied", error: "A host didn't let you in." }, { status: 403, headers: noStore });
    }
  }

  // The display name is set by the server, so a client can't join as someone else.
  const token = await createJoinToken(session.user, found.meeting.roomName);
  return Response.json({ token, url: livekitPublicUrl(), isHost, waitingRoom }, { headers: noStore });
}
