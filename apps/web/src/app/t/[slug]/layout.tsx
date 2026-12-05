import Link from "next/link";
import { notFound } from "next/navigation";
import { createChannel, leaveTeam } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { RealtimeProvider } from "@/components/realtime-provider";
import { SignOutButton } from "@/components/sign-out-button";
import { DmStarter } from "@/components/dm-starter";
import { SidebarSync } from "@/components/sidebar-sync";
import { listDms, listSidebarChannels, listTeamMembers } from "@/lib/channels";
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

  const [list, dms, people] = await Promise.all([
    listSidebarChannels(team.id, user.id),
    listDms(team.id, user.id),
    listTeamMembers(team.id),
  ]);

  const canInvite = role === "owner" || role === "admin";

  return (
    <RealtimeProvider>
      <SidebarSync userId={user.id} />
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
              {c.type === "private" ? "🔒" : "#"} {c.name}
            </Link>
          ))}
          <h3 className="pt-3 text-xs font-medium uppercase tracking-wide opacity-60">Direct messages</h3>
          {dms.map((d) => (
            <Link key={d.id} href={`/t/${slug}/c/${d.id}`} className="block truncate rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10">
              {d.partnerName}
            </Link>
          ))}
        </nav>

        <DmStarter slug={slug} people={people.filter((p) => p.id !== user.id)} />

        <ActionForm action={createChannel.bind(null, slug)} placeholder="new-channel" label="Add" privateToggle />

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
