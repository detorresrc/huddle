import { z } from "zod";
import { getMeetingDetail, buildIcs } from "@/lib/calendar";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) return new Response("Not found", { status: 404 });
  const detail = await getMeetingDetail(meetingId, session.user.id);
  if (!detail) return new Response("Not found", { status: 404 });

  const { meeting, organizerName } = detail;
  const origin = process.env.BETTER_AUTH_URL ?? new URL(req.url).origin;
  const ics = buildIcs({
    id: meeting.id,
    title: meeting.title,
    description: meeting.description,
    startsAt: meeting.startsAt!,
    endsAt: meeting.endsAt ?? new Date(meeting.startsAt!.getTime() + 60 * 60_000),
    joinUrl: `${origin}/m/${meeting.id}`,
    organizerName,
    cancelled: !!meeting.cancelledAt,
  });
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="meeting.ics"',
      "cache-control": "private, no-store",
    },
  });
}
