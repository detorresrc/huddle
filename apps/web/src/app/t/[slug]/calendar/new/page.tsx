import { notFound } from "next/navigation";
import { createScheduledMeeting } from "@/app/calendar-actions";
import { MeetingForm } from "@/components/meeting-form";
import { listTeamMembers } from "@/lib/channels";
import { getMembership, requireUser } from "@/lib/session";

export default async function NewMeetingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const people = (await listTeamMembers(membership.team.id)).filter((p) => p.id !== user.id);

  return (
    <>
      <header className="border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">New meeting</h1>
      </header>
      <div className="overflow-y-auto">
        <MeetingForm
          action={createScheduledMeeting.bind(null, slug)}
          people={people}
          cancelHref={`/t/${slug}/calendar`}
          submitLabel="Schedule"
        />
      </div>
    </>
  );
}
