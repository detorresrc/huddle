import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { teamMembers, teams } from "@huddle/db";
import { createTeam } from "@/app/actions";
import { Avatar } from "@/components/avatar";
import { Brand } from "@/components/brand";
import { CreateTeamForm } from "@/components/create-team-form";
import { SignOutButton } from "@/components/sign-out-button";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canCreateTeams } from "@/lib/signup-policy";

const ROLE_LABEL = { owner: "Owner", admin: "Admin", member: "Member" } as const;

/** A team's initials on a colour picked from its name, like a profile picture. */
function TeamTile({ name }: { name: string }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return (
    <span
      aria-hidden="true"
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 30) % 360} 65% 42%))` }}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-base font-semibold text-white shadow-sm"
    >
      {initials}
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function TeamsPage() {
  const user = await requireUser();
  const myTeams = await db
    .select({
      id: teams.id,
      name: teams.name,
      slug: teams.slug,
      role: teamMembers.role,
      members: sql<number>`(select count(*)::int from team_members m where m.team_id = ${teams.id})`,
      channels: sql<number>`(select count(*)::int from channels c where c.team_id = ${teams.id} and c.type <> 'dm' and c.archived_at is null)`,
    })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(teamMembers.userId, user.id))
    .orderBy(teams.name);
  const mayCreate = await canCreateTeams(user.email);
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface">
      <header className="sticky top-0 z-10 border-b border-line bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <div className="flex min-w-0 items-center gap-1 sm:gap-3">
            <Link
              href="/profile"
              title="Your profile"
              className="flex min-w-0 items-center gap-2.5 rounded-full py-1 pl-1 pr-3 text-sm hover:bg-black/[0.04] dark:hover:bg-white/5"
            >
              <Avatar name={user.name} image={user.image} size={32} />
              <span className="hidden min-w-0 flex-col leading-tight sm:flex">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs text-muted">{user.email}</span>
              </span>
            </Link>
            <span aria-hidden="true" className="hidden h-6 w-px bg-line sm:block" />
            <SignOutButton className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/5" />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-10 px-4 py-10 sm:px-6 sm:py-14">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Welcome back, {firstName}</h1>
          <p className="text-muted">
            {myTeams.length ? "Pick up where you left off, or start something new." : "You're not in a team yet. Create one, or open an invite link from a teammate."}
          </p>
        </div>

        <section aria-labelledby="your-teams" className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 id="your-teams" className="text-sm font-semibold uppercase tracking-wider text-muted">
              Your teams
            </h2>
            {myTeams.length > 0 && <span className="text-sm text-muted">{plural(myTeams.length, "team", "teams")}</span>}
          </div>

          {myTeams.length === 0 ? (
            <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/15">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <p className="font-medium">No teams yet</p>
              <p className="max-w-sm text-sm text-muted">Teams hold your channels, conversations and meetings. Create one below, or ask a teammate for their invite link.</p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {myTeams.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/t/${t.slug}`}
                    className="card group flex h-full flex-col gap-4 p-5 transition hover:-translate-y-0.5 hover:border-brand-500/40 hover:shadow-lg hover:shadow-brand-900/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                  >
                    <div className="flex items-start gap-3">
                      <TeamTile name={t.name} />
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="truncate text-base font-semibold">{t.name}</p>
                        <p className="text-xs text-muted">{ROLE_LABEL[t.role]}</p>
                      </div>
                    </div>
                    <div className="mt-auto flex items-center justify-between border-t border-line pt-4 text-sm">
                      <span className="text-muted">
                        {plural(t.members, "member", "members")} · {plural(t.channels, "channel", "channels")}
                      </span>
                      <span className="flex items-center gap-1 font-medium text-brand-600 dark:text-brand-500">
                        Open
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="new-team" className="grid gap-4 md:grid-cols-5">
          <div className="card space-y-4 p-6 md:col-span-3">
            <div className="space-y-1">
              <h2 id="new-team" className="text-lg font-semibold">Create a team</h2>
              <p className="text-sm text-muted">You&apos;ll be the owner. A #general channel is set up for you, and you can invite people right away.</p>
            </div>
            {mayCreate ? (
              <CreateTeamForm action={createTeam} />
            ) : (
              <p className="rounded-lg bg-surface p-3 text-sm text-muted">On this server, new teams are created by server admins.</p>
            )}
          </div>
          <div className="card space-y-2 p-6 md:col-span-2">
            <h2 className="text-lg font-semibold">Joining a team?</h2>
            <p className="text-sm text-muted">
              Open the invite link a team owner or admin sent you. It brings you straight in, signed in as {user.email}.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
