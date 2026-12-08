import { eq } from "drizzle-orm";
import { TrackSource } from "livekit-server-sdk";
import { z } from "zod";
import { meetings } from "@huddle/db";
import { db } from "@/lib/db";
import { roomService } from "@/lib/livekit";
import { revokeAdmission, usesWaitingRoom } from "@/lib/lobby";
import { getJoinableMeeting, isMeetingHost } from "@/lib/meetings";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mute"), identity: z.string().min(1).max(100) }),
  z.object({ action: z.literal("remove"), identity: z.string().min(1).max(100) }),
  z.object({ action: z.literal("mute_all") }),
  z.object({ action: z.literal("end") }),
]);

/** LiveKit's "not found" means the person or room is already gone; treat it as done. */
const isNotFound = (err: unknown) => (err as { status?: number }).status === 404;

async function muteMicrophone(room: string, identity: string) {
  const participant = await roomService().getParticipant(room, identity);
  const mics = participant.tracks.filter((t) => t.source === TrackSource.MICROPHONE && !t.muted);
  for (const t of mics) await roomService().mutePublishedTrack(room, identity, t.sid, true);
  return mics.length;
}

/**
 * Host actions on a live meeting. The server checks that the caller is a host; LiveKit
 * enforces the result (a muted microphone stays muted until its owner turns it back on).
 */
export async function POST(req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) return Response.json({ error: "not found" }, { status: 404 });
  const found = await getJoinableMeeting(session.user.id, meetingId);
  if (!found) return Response.json({ error: "not found" }, { status: 404 });
  if (!isMeetingHost(session.user.id, found)) return Response.json({ error: "Only hosts can do this" }, { status: 403 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid request" }, { status: 400 });
  const body = parsed.data;
  const room = found.meeting.roomName;
  const me = session.user.id;

  try {
    switch (body.action) {
      case "mute":
        return Response.json({ muted: await muteMicrophone(room, body.identity) });
      case "mute_all": {
        const people = await roomService().listParticipants(room);
        let muted = 0;
        for (const p of people) if (p.identity !== me) muted += await muteMicrophone(room, p.identity);
        return Response.json({ muted });
      }
      case "remove":
        if (body.identity === me) return Response.json({ error: "Use Leave to leave the meeting" }, { status: 400 });
        // With a waiting room, someone who was removed has to be let in again.
        if (usesWaitingRoom(found.meeting)) await revokeAdmission(found.meeting.id, body.identity);
        await roomService().removeParticipant(room, body.identity);
        return Response.json({ ok: true });
      case "end":
        // Instant meetings are over for good; a scheduled or recurring meeting can be joined again later.
        if (!found.meeting.startsAt) {
          await db.update(meetings).set({ endedAt: new Date() }).where(eq(meetings.id, meetingId));
        }
        await roomService().deleteRoom(room);
        return Response.json({ ok: true });
    }
  } catch (err) {
    if (isNotFound(err)) return Response.json({ ok: true, note: "already gone" });
    console.error("moderation failed", body.action, err);
    return Response.json({ error: "The meeting server did not respond. Try again." }, { status: 502 });
  }
}
