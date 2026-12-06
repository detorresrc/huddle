import { notFound } from "next/navigation";
import { z } from "zod";
import { MeetingRoom } from "@/components/meeting-room";
import { getJoinableMeeting, joinBlockedReason } from "@/lib/meetings";
import { requireUser } from "@/lib/session";

export default async function MeetingPage({ params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) notFound();
  const user = await requireUser(`/m/${meetingId}`);
  const found = await getJoinableMeeting(user.id, meetingId);
  if (!found) notFound();

  const { meeting, teamSlug } = found;
  const backHref = meeting.channelId ? `/t/${teamSlug}/c/${meeting.channelId}` : `/t/${teamSlug}/calendar`;
  const blocked = joinBlockedReason(meeting);
  if (blocked) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
        <h1 className="text-xl font-semibold">{meeting.title}</h1>
        <p role="status">{blocked}</p>
        <a href={backHref} className="text-sm underline">Back</a>
      </main>
    );
  }

  return <MeetingRoom meetingId={meeting.id} title={meeting.title} userName={user.name} backHref={backHref} />;
}
