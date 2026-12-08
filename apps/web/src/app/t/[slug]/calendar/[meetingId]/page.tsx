import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { cancelOccurrence, cancelScheduledMeeting } from "@/app/calendar-actions";
import { ConfirmButton } from "@/components/confirm-button";
import { CheckCircleIcon, ClockIcon, HelpCircleIcon, RepeatIcon, XCircleIcon } from "@/components/icons";
import { LocalTimeRange } from "@/components/local-time";
import { RsvpButtons } from "@/components/rsvp-buttons";
import { getMeetingDetail, shownOccurrence, toSeries } from "@/lib/calendar";
import { durationMs, RECURRENCE_LABELS } from "@/lib/recurrence";
import { getMembership, requireUser } from "@/lib/session";

const STATUS: Record<string, { label: string; icon: React.ReactNode; className: string }> = {
  accepted: { label: "Accepted", icon: <CheckCircleIcon size={14} />, className: "text-green-700 dark:text-green-400" },
  declined: { label: "Declined", icon: <XCircleIcon size={14} />, className: "text-red-700 dark:text-red-400" },
  tentative: { label: "Maybe", icon: <HelpCircleIcon size={14} />, className: "text-amber-700 dark:text-amber-400" },
  pending: { label: "No reply", icon: <ClockIcon size={14} />, className: "opacity-70" },
};

export default async function MeetingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; meetingId: string }>;
  searchParams: Promise<{ at?: string }>;
}) {
  const { slug, meetingId } = await params;
  const { at } = await searchParams;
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
  const series = toSeries(meeting);
  const shownStart = shownOccurrence(meeting, at);
  const shownEnd = new Date(shownStart.getTime() + durationMs(series));
  const repeatText = meeting.recurrence
    ? `${RECURRENCE_LABELS[meeting.recurrence]}${meeting.recurrenceUntil ? `, until ${meeting.recurrenceUntil.toLocaleDateString("en-US", { timeZone: meeting.timeZone, dateStyle: "medium" })}` : ""} (${meeting.timeZone.replace(/_/g, " ")} time)`
    : null;

  return (
    <>
      <header className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">{meeting.title}</h1>
        <Link href={`/t/${slug}/calendar`} className="text-sm underline opacity-70">Back to calendar</Link>
      </header>
      <div className="mx-auto w-full max-w-xl space-y-5 overflow-y-auto p-4">
        {cancelled && <p role="status" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">This meeting was cancelled.</p>}

        <p className="text-sm"><LocalTimeRange startIso={shownStart.toISOString()} endIso={shownEnd.toISOString()} /></p>
        {repeatText && (
          <p className="flex items-center gap-1.5 text-sm opacity-80">
            <RepeatIcon size={14} /> {repeatText}
          </p>
        )}
        <p className="text-sm opacity-70">Organized by {organizerName}</p>
        {meeting.waitingRoom && (
          <p className="text-sm opacity-80">Waiting room: invitees wait until a host lets them in.</p>
        )}
        {meeting.description && <p className="whitespace-pre-wrap text-sm">{meeting.description}</p>}

        {!cancelled && (
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`/m/${meeting.id}`} className="btn-primary">Join meeting</Link>
            <a href={`/api/meetings/${meeting.id}/ics`} className="text-sm underline">Add to calendar (.ics)</a>
          </div>
        )}

        {!cancelled && mine && !isOrganizer && (
          <div className="space-y-1">
            <p className="text-sm font-medium">Will you attend?{meeting.recurrence ? " (applies to the whole series)" : ""}</p>
            <RsvpButtons slug={slug} meetingId={meeting.id} current={mine.status} />
          </div>
        )}

        <section aria-label="Attendees" className="space-y-1">
          <h2 className="text-sm font-medium">Attendees ({attendees.length})</h2>
          <ul className="space-y-1 text-sm">
            {attendees.map((a) => (
              <li key={a.id} className="flex items-center justify-between rounded px-2 py-1 odd:bg-black/5 dark:odd:bg-white/5">
                <span>{a.name}{a.id === meeting.createdBy ? " (organizer)" : ""}</span>
                {a.id !== meeting.createdBy && (
                  <span className={`flex items-center gap-1 ${STATUS[a.status].className}`}>
                    {STATUS[a.status].icon} {STATUS[a.status].label}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        {isOrganizer && !cancelled && (
          <div className="flex items-center gap-4 border-t border-black/10 pt-4 dark:border-white/15">
            <Link href={`/t/${slug}/calendar/${meeting.id}/edit`} className="text-sm underline">Edit</Link>
            {meeting.recurrence && (
              <form action={cancelOccurrence.bind(null, slug, meeting.id, shownStart.toISOString())}>
                <ConfirmButton message="Cancel only this occurrence? Attendees will be notified." className="text-sm text-red-600 underline">
                  Cancel this occurrence
                </ConfirmButton>
              </form>
            )}
            <form action={cancelScheduledMeeting.bind(null, slug, meeting.id)}>
              <ConfirmButton
                message={meeting.recurrence ? "Cancel every occurrence of this series? Attendees will be notified." : "Cancel this meeting? Attendees will be notified."}
                className="text-sm text-red-600 underline"
              >
                {meeting.recurrence ? "Cancel the series" : "Cancel meeting"}
              </ConfirmButton>
            </form>
          </div>
        )}
      </div>
    </>
  );
}
