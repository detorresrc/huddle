import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { notifications } from "@huddle/db";
import { LocalTime } from "@/components/local-time";
import { MarkActivityRead } from "@/components/mark-activity-read";
import { db } from "@/lib/db";
import { getMembership, requireUser } from "@/lib/session";

type Data = {
  channelId?: string;
  messageId?: string;
  meetingId?: string;
  title?: string;
  occurrence?: string;
  startsAt?: string;
  channelName: string | null;
  authorName: string;
  preview: string;
  emoji?: string;
};

function describe(type: string, d: Data) {
  const where = d.channelName ? `in #${d.channelName}` : "in a direct message";
  if (type === "mention") return `${d.authorName} mentioned you ${where}`;
  if (type === "reminder") return `Reminder: ${d.authorName}'s message ${where}`;
  if (type === "thread_reply") return `${d.authorName} replied to your message ${where}`;
  if (type === "meeting_invite") return `${d.authorName} invited you to ${d.title}`;
  if (type === "meeting_updated") return `${d.authorName} updated ${d.title}`;
  if (type === "meeting_cancelled") {
    return d.occurrence
      ? `${d.authorName} cancelled one occurrence of ${d.title} (${new Date(d.occurrence).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })})`
      : `${d.authorName} cancelled ${d.title}`;
  }
  if (type === "meeting_starting") return `${d.title} starts soon`;
  if (type === "reaction") return `${d.authorName} reacted ${d.emoji ?? ""} to your message ${where}`;
  return d.authorName;
}

export default async function ActivityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();

  const items = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, user.id), sql`${notifications.data}->>'teamId' = ${membership.team.id}`))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  return (
    <>
      <header className="border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold">Activity</h1>
      </header>
      <MarkActivityRead hasUnread={items.some((i) => !i.readAt)} />
      <ul className="flex-1 space-y-1 overflow-y-auto p-2">
        {items.length === 0 && <li className="p-6 text-center text-sm opacity-60">Nothing yet. Mentions, replies and reactions show up here.</li>}
        {items.map((n) => {
          const d = n.data as unknown as Data;
          const href = d.meetingId
            ? `/t/${slug}/calendar/${d.meetingId}`
            : `/t/${slug}/c/${d.channelId}${d.messageId ? `?m=${d.messageId}` : ""}`;
          return (
            <li key={n.id}>
              <Link
                href={href}
                className={`block rounded-lg px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10 ${n.readAt ? "" : "bg-blue-500/10"}`}
              >
                <p className="text-sm font-medium">{describe(n.type, d)}</p>
                {d.meetingId && d.startsAt ? (
                  <p className="text-sm opacity-70">
                    {n.type === "meeting_cancelled" ? "Was scheduled for " : "Starts "}
                    <LocalTime iso={d.occurrence ?? d.startsAt} options={{ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }} />
                  </p>
                ) : (
                  <p className="truncate text-sm opacity-70">{d.preview}</p>
                )}
                <time className="text-xs opacity-50" dateTime={n.createdAt.toISOString()} suppressHydrationWarning>
                  {n.createdAt.toLocaleString()}
                </time>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
