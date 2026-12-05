import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { channels } from "@huddle/db";
import { createChannel, leaveTeam } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { RealtimeProvider } from "@/components/realtime-provider";
import { SignOutButton } from "@/components/sign-out-button";
import { db } from "@/lib/db";
import { getMembership, requireUser } from "@/lib/session";

export default async function TeamLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const { team, role } = membership;

  const list = await db
    .select({ id: channels.id, name: channels.name })
    .from(channels)
    .where(eq(channels.teamId, team.id))
    .orderBy(asc(channels.name));

  const canInvite = role === "owner" || role === "admin";

  return (
    <RealtimeProvider>
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col gap-4 border-r border-black/10 p-4 dark:border-white/15">
        <div>
          <Link href="/teams" className="text-xs opacity-60 hover:underline">All teams</Link>
          <h2 className="truncate text-lg font-semibold">{team.name}</h2>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Channels">
          <h3 className="text-xs font-medium uppercase tracking-wide opacity-60">Channels</h3>
          {list.map((c) => (
            <Link key={c.id} href={`/t/${slug}/c/${c.id}`} className="block truncate rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10">
              # {c.name}
            </Link>
          ))}
        </nav>

        <ActionForm action={createChannel.bind(null, slug)} placeholder="new-channel" label="Add" />

        {canInvite && (
          <div className="space-y-1 text-xs">
            <p className="font-medium">Invite link</p>
            <code className="block break-all rounded bg-black/5 p-2 dark:bg-white/10">/join/{team.inviteCode}</code>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-black/10 pt-3 text-xs dark:border-white/15">
          <span className="truncate opacity-70">{user.name}</span>
          <SignOutButton />
        </div>
        {role !== "owner" && (
          <form action={leaveTeam.bind(null, slug)}>
            <button className="text-xs underline opacity-60 hover:opacity-100">Leave team</button>
          </form>
        )}
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">{children}</section>
    </div>
    </RealtimeProvider>
  );
}
