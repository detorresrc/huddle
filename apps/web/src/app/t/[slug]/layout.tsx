import Link from "next/link";
import { notFound } from "next/navigation";
import { createChannel, leaveTeam } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { RealtimeProvider } from "@/components/realtime-provider";
import { SignOutButton } from "@/components/sign-out-button";
import { PushToggle } from "@/components/push-toggle";
import { InstallApp } from "@/components/install-app";
import { MobileShell } from "@/components/mobile-shell";
import { SearchIcon } from "@/components/icons";
import { PresenceProvider } from "@/components/presence-provider";
import { StatusMenu } from "@/components/status-menu";
import { teamStatuses } from "@/lib/status";
import { SidebarNav } from "@/components/sidebar-nav";
import { UnreadProvider } from "@/components/unread-provider";
import { Avatar } from "@/components/avatar";
import { DmStarter } from "@/components/dm-starter";
import { SidebarSync } from "@/components/sidebar-sync";
import { BuzzListener } from "@/components/buzz-listener";
import { listArchivedChannels, listDms, listSidebarChannels, listTeamMembers } from "@/lib/channels";
import { getMembership, requireUser } from "@/lib/session";
import { getUnreadActivityCount, getUnreadCounts, myTeamsWithUnread } from "@/lib/unread";
import { TeamSwitcher } from "@/components/team-switcher";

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

  const [list, archived, dms, people, counts, activity, statuses, myTeams] = await Promise.all([
    listSidebarChannels(team.id, user.id),
    listArchivedChannels(team.id, user.id),
    listDms(team.id, user.id),
    listTeamMembers(team.id),
    getUnreadCounts(team.id, user.id),
    getUnreadActivityCount(user.id),
    teamStatuses(team.id),
    myTeamsWithUnread(user.id),
  ]);

  const canInvite = role === "owner" || role === "admin";

  return (
    <RealtimeProvider>
      <SidebarSync userId={user.id} />
      <BuzzListener userId={user.id} slug={slug} />
      <PresenceProvider teamId={team.id} initialStatuses={statuses} awayAfterMs={Number(process.env.PRESENCE_AWAY_MS) || undefined}>
      <UnreadProvider userId={user.id} initialCounts={counts} initialActivity={activity}>
    <MobileShell
      teamName={team.name}
      sidebar={<>
        <div className="pr-8 md:pr-0">
          <h2 className="sr-only">{team.name}</h2>
          <TeamSwitcher current={{ name: team.name, slug, role }} teams={myTeams} />
        </div>

        <form role="search" action={`/t/${slug}/search`} className="relative">
          <SearchIcon size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
          <input type="search" name="q" placeholder="Search" aria-label="Search messages and files" maxLength={200} className="input py-1.5 pl-8" />
        </form>

        <SidebarNav
          slug={slug}
          channels={list.map((c) => ({ id: c.id, label: c.name, type: c.type, muted: c.muted }))}
          archived={archived.map((c) => ({ id: c.id, label: c.name, type: c.type }))}
          dms={dms.map((d) => ({ id: d.id, label: d.partnerName, type: d.isGroup ? "group" : undefined, userId: d.partnerId ?? undefined, muted: d.muted }))}
        />

        <DmStarter slug={slug} people={people.filter((p) => p.id !== user.id)} />

        <ActionForm action={createChannel.bind(null, slug)} placeholder="new-channel" label="Add" privateToggle />

        {canInvite && (
          <Link href={`/t/${slug}/members#invite`} className="btn-primary block text-center">
            Invite people
          </Link>
        )}

        <InstallApp />
        <PushToggle />
        <StatusMenu userId={user.id} />
        <div className="flex items-center justify-between border-t border-black/10 pt-3 text-xs dark:border-white/15">
          <Link href="/profile" className="flex min-w-0 items-center gap-2 hover:underline" title="Your profile">
            <Avatar name={user.name} image={user.image} size={24} />
            <span className="truncate">{user.name}</span>
          </Link>
          <SignOutButton />
        </div>
        {role !== "owner" && (
          <form action={leaveTeam.bind(null, slug)}>
            <button className="text-xs underline opacity-60 hover:opacity-100">Leave team</button>
          </form>
        )}
      </>}
    >
      {children}
    </MobileShell>
      </UnreadProvider>
      </PresenceProvider>
    </RealtimeProvider>
  );
}
