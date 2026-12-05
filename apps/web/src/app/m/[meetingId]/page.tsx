import { notFound } from "next/navigation";
import { z } from "zod";
import { MeetingRoom } from "@/components/meeting-room";
import { getJoinableMeeting } from "@/lib/meetings";
import { requireUser } from "@/lib/session";

export default async function MeetingPage({ params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) notFound();
  const user = await requireUser(`/m/${meetingId}`);
  const found = await getJoinableMeeting(user.id, meetingId);
  if (!found) notFound();

  const { meeting, teamSlug } = found;
  const backHref = meeting.channelId ? `/t/${teamSlug}/c/${meeting.channelId}` : `/t/${teamSlug}`;

  return <MeetingRoom meetingId={meeting.id} title={meeting.title} userName={user.name} backHref={backHref} />;
}
