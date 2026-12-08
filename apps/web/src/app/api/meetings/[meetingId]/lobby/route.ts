import { z } from "zod";
import { decide, listWaiting, usesWaitingRoom } from "@/lib/lobby";
import { getJoinableMeeting, isMeetingHost } from "@/lib/meetings";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("admit"), userId: z.string().min(1).max(100) }),
  z.object({ action: z.literal("deny"), userId: z.string().min(1).max(100) }),
  z.object({ action: z.literal("admit_all") }),
]);

/** Loads the meeting for a host, or returns the error response. */
async function forHost(meetingId: string) {
  const session = await getSession();
  if (!session) return { error: Response.json({ error: "unauthorized" }, { status: 401 }) };
  if (!z.uuid().safeParse(meetingId).success) return { error: Response.json({ error: "not found" }, { status: 404 }) };
  const found = await getJoinableMeeting(session.user.id, meetingId);
  if (!found) return { error: Response.json({ error: "not found" }, { status: 404 }) };
  if (!isMeetingHost(session.user.id, found)) return { error: Response.json({ error: "Only hosts can do this" }, { status: 403 }) };
  if (!usesWaitingRoom(found.meeting)) return { error: Response.json({ error: "This meeting has no waiting room" }, { status: 400 }) };
  return { userId: session.user.id };
}

/** Hosts: who is waiting to be let in. */
export async function GET(_req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;
  const host = await forHost(meetingId);
  if (host.error) return host.error;
  return Response.json({ waiting: await listWaiting(meetingId) }, { headers: { "cache-control": "no-store" } });
}

/** Hosts: let someone in, turn them away, or let everyone waiting in. */
export async function POST(req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;
  const host = await forHost(meetingId);
  if (host.error) return host.error;
  const parsed = actionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid request" }, { status: 400 });

  const body = parsed.data;
  const count =
    body.action === "admit_all"
      ? await decide(meetingId, host.userId, "admitted", "all")
      : await decide(meetingId, host.userId, body.action === "admit" ? "admitted" : "denied", [body.userId]);
  return Response.json({ ok: true, count, waiting: await listWaiting(meetingId) });
}
