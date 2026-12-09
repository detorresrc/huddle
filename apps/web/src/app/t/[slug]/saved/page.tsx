import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { savedMessages } from "@huddle/db";
import { userTopic } from "@huddle/shared/events";
import { Avatar } from "@/components/avatar";
import { cancelReminder } from "@/app/extra-actions";
import { ChannelIcon, ClockIcon } from "@/components/icons";
import { LocalTime } from "@/components/local-time";
import { listDms } from "@/lib/channels";
import { db } from "@/lib/db";
import { toPlainText } from "@/lib/format";
import { listSaved } from "@/lib/pins";
import { publish } from "@/lib/realtime";
import { upcomingReminders } from "@/lib/reminders-list";
import { getMembership, requireUser } from "@/lib/session";

async function unsave(slug: string, messageId: string) {
  "use server";
  const user = await requireUser();
  if (!z.uuid().safeParse(messageId).success) return;
  await db.delete(savedMessages).where(and(eq(savedMessages.userId, user.id), eq(savedMessages.messageId, messageId)));
  await publish(userTopic(user.id), { type: "saved.changed", messageId, saved: false });
  revalidatePath(`/t/${slug}/saved`);
}

async function cancel(slug: string, id: string) {
  "use server";
  await cancelReminder(id);
  revalidatePath(`/t/${slug}/saved`);
}

export default async function SavedPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();

  const [items, dms, reminders] = await Promise.all([
    listSaved(user.id, membership.team.id),
    listDms(membership.team.id, user.id),
    upcomingReminders(membership.team.id, user.id),
  ]);
  const dmNames = new Map(dms.map((d) => [d.id, d.partnerName]));

  return (
    <>
      <header className="border-b border-black/10 px-3 py-2 sm:px-4 sm:py-3 dark:border-white/15">
        <h1 className="font-semibold">Saved</h1>
      </header>
      <div className="flex-1 overflow-y-auto">
      {reminders.length > 0 && (
        <section aria-labelledby="reminders-heading" className="border-b border-black/10 p-2 dark:border-white/15">
          <h2 id="reminders-heading" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted">Upcoming reminders</h2>
          <ul aria-label="Upcoming reminders" className="space-y-1">
            {reminders.map((r) => (
              <li key={r.id} className="relative rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                <Link href={`/t/${slug}/c/${r.channelId}?m=${r.messageId}`} className="flex items-start gap-3 px-3 py-2 pr-20">
                  <ClockIcon size={16} className="mt-0.5 shrink-0 text-brand-600" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-brand-700 dark:text-brand-500">
                      <LocalTime iso={r.remindAt.toISOString()} options={{ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }} />
                    </p>
                    <p className="line-clamp-2 break-words text-sm">{toPlainText(r.body) || "A message with attachments"}</p>
                  </div>
                </Link>
                <form action={cancel.bind(null, slug, r.id)} className="absolute right-3 top-2">
                  <button className="text-xs underline opacity-70 hover:opacity-100">Cancel</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul aria-label="Saved messages" className="space-y-1 p-2">
        {items.length === 0 && (
          <li className="p-6 text-center text-sm opacity-60">
            Nothing saved yet. Use the bookmark button on a message to keep it here. Only you can see what you save.
          </li>
        )}
        {items.map((m) => {
          const where = m.channelType === "dm" ? (dmNames.get(m.channelId) ?? "Direct message") : m.channelName;
          const text = toPlainText(m.body);
          return (
            <li key={m.id} className="relative rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
              <Link href={`/t/${slug}/c/${m.channelId}?m=${m.id}`} className="flex gap-3 px-3 py-2 pr-20">
                <Avatar name={m.authorName} image={m.authorImage} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-medium">{m.authorName}</span>
                    <span className="flex items-center gap-1 text-xs opacity-60">
                      {m.channelType !== "dm" && <ChannelIcon type={m.channelType} size={12} />}
                      {where}
                      {m.threadRootId && " · in a thread"}
                    </span>
                    <span className="text-xs opacity-50">
                      <LocalTime iso={m.createdAt} options={{ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }} />
                    </span>
                  </div>
                  <p className="line-clamp-3 break-words text-sm">
                    {text || (m.fileCount ? `${m.fileCount} file${m.fileCount === 1 ? "" : "s"}` : "")}
                  </p>
                </div>
              </Link>
              <form action={unsave.bind(null, slug, m.id)} className="absolute right-3 top-2">
                <button className="text-xs underline opacity-70 hover:opacity-100">Remove</button>
              </form>
            </li>
          );
        })}
      </ul>
      </div>
    </>
  );
}
