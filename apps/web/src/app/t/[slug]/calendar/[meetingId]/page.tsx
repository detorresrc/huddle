import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { cancelScheduledMeeting } from "@/app/calendar-actions";
import { ConfirmButton } from "@/components/confirm-button";
import { LocalTimeRange } from "@/components/local-time";
import { RsvpButtons } from "@/components/rsvp-buttons";
import { getMeetingDetail } from "@/lib/calendar";
import { getMembership, requireUser } from "@/lib/session";

const STATUS: Record<string, string> = { accepted: "✅ Accepted", declined: "❌ Declined", tentative: "❔ Maybe", pending: "⏳ No reply" };

export default async function MeetingDetailPage({ params }: { params: Promise<{ slug: string; meetingId: string }> }) {
  const { slug, meetingId } = await params;
  if (!z.uuid().safeParse(meetingId).success) notFound();
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id) notFound();

  const { meeting, attendees, organizerName } = detail;
  const isOrganizer = meeting.createdBy === user.id;
  const mine = attendees.find((a) => a.id === user.id);
  const cancelled = !!meeting.cancelledAt;
  const end = meeting.endsAt ?? meeting.startsAt!;

  return (
    <>
      <header className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">{meeting.title}</h1>
        <Link href={`/t/${slug}/calendar`} className="text-sm underline opacity-70">Back to calendar</Link>
      </header>
      <div className="mx-auto w-full max-w-xl space-y-5 overflow-y-auto p-4">
        {cancelled && <p role="status" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">This meeting was cancelled.</p>}

        <p className="text-sm"><LocalTimeRange startIso={meeting.startsAt!.toISOString()} endIso={end.toISOString()} /></p>
        <p className="text-sm opacity-70">Organized by {organizerName}</p>
        {meeting.description && <p className="whitespace-pre-wrap text-sm">{meeting.description}</p>}

        {!cancelled && (
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`/m/${meeting.id}`} className="btn-primary">Join meeting</Link>
            <a href={`/api/meetings/${meeting.id}/ics`} className="text-sm underline">Add to calendar (.ics)</a>
          </div>
        )}

        {!cancelled && mine && !isOrganizer && (
          <div className="space-y-1">
            <p className="text-sm font-medium">Will you attend?</p>
            <RsvpButtons slug={slug} meetingId={meeting.id} current={mine.status} />
          </div>
        )}

        <section aria-label="Attendees" className="space-y-1">
          <h2 className="text-sm font-medium">Attendees ({attendees.length})</h2>
          <ul className="space-y-1 text-sm">
            {attendees.map((a) => (
              <li key={a.id} className="flex items-center justify-between rounded px-2 py-1 odd:bg-black/5 dark:odd:bg-white/5">
                <span>{a.name}{a.id === meeting.createdBy ? " (organizer)" : ""}</span>
                <span className="opacity-70">{a.id === meeting.createdBy ? "" : STATUS[a.status]}</span>
              </li>
            ))}
          </ul>
        </section>

        {isOrganizer && !cancelled && (
          <div className="flex items-center gap-4 border-t border-black/10 pt-4 dark:border-white/15">
            <Link href={`/t/${slug}/calendar/${meeting.id}/edit`} className="text-sm underline">Edit</Link>
            <form action={cancelScheduledMeeting.bind(null, slug, meeting.id)}>
              <ConfirmButton message="Cancel this meeting? Attendees will be notified." className="text-sm text-red-600 underline">
                Cancel meeting
              </ConfirmButton>
            </form>
          </div>
        )}
      </div>
    </>
  );
}
