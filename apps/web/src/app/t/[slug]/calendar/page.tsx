import { notFound } from "next/navigation";
import { CalendarView } from "@/components/calendar-view";
import { listCalendarWindow } from "@/lib/calendar";
import { getMembership, requireUser } from "@/lib/session";

export default async function CalendarPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();

  // A generous window so month navigation in the browser needs no further requests.
  const items = await listCalendarWindow(membership.team.id, user.id);

  return (
    <>
      <header className="border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">Calendar</h1>
      </header>
      <CalendarView slug={slug} items={items} />
    </>
  );
}
