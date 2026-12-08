import { notFound } from "next/navigation";
import { z } from "zod";
import { updateScheduledMeeting } from "@/app/calendar-actions";
import { MeetingForm } from "@/components/meeting-form";
import { getMeetingDetail } from "@/lib/calendar";
import { untilDateString } from "@/lib/recurrence";
import { listTeamMembers } from "@/lib/channels";
import { getMembership, requireUser } from "@/lib/session";

export default async function EditMeetingPage({ params }: { params: Promise<{ slug: string; meetingId: string }> }) {
  const { slug, meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) notFound();
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id || detail.meeting.createdBy !== user.id || detail.meeting.cancelledAt) notFound();

  const { meeting, attendees } = detail;
  const people = (await listTeamMembers(membership.team.id)).filter((p) => p.id !== user.id);

  return (
    <>
      <header className="border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">Edit meeting</h1>
      </header>
      <div className="overflow-y-auto">
        <MeetingForm
          action={updateScheduledMeeting.bind(null, slug, meeting.id)}
          people={people}
          cancelHref={`/t/${slug}/calendar/${meeting.id}`}
          submitLabel="Save changes"
          initial={{
            title: meeting.title,
            description: meeting.description ?? "",
            startsAt: meeting.startsAt!.toISOString(),
            endsAt: (meeting.endsAt ?? meeting.startsAt!).toISOString(),
            attendeeIds: attendees.filter((a) => a.id !== user.id).map((a) => a.id),
            recurrence: meeting.recurrence ?? "",
            until: untilDateString(meeting.recurrenceUntil, meeting.timeZone),
            waitingRoom: meeting.waitingRoom,
          }}
        />
      </div>
    </>
  );
}
