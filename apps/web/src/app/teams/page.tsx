import Link from "next/link";
import { eq } from "drizzle-orm";
import { teamMembers, teams } from "@huddle/db";
import { createTeam } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { canCreateTeams } from "@/lib/signup-policy";
import { SignOutButton } from "@/components/sign-out-button";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

export default async function TeamsPage() {
  const user = await requireUser();
  const myTeams = await db
    .select({ id: teams.id, name: teams.name, slug: teams.slug })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(teamMembers.userId, user.id))
    .orderBy(teams.name);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-8 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your teams</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="opacity-70">{user.email}</span>
          <Link href="/profile" className="underline opacity-70 hover:opacity-100">Profile</Link>
          <SignOutButton />
        </div>
      </header>

      {myTeams.length === 0 ? (
        <p className="opacity-70">You are not in any team yet. Create one, or open an invite link.</p>
      ) : (
        <ul className="space-y-2">
          {myTeams.map((t) => (
            <li key={t.id}>
              <Link href={`/t/${t.slug}`} className="block rounded-lg border border-black/10 p-3 hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10">
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Create a team</h2>
        {(await canCreateTeams(user.email)) ? (
          <ActionForm action={createTeam} placeholder="Team name" label="Create" />
        ) : (
          <p className="text-sm opacity-70">On this server, new teams are created by server admins. Ask a team owner for an invite link to join one.</p>
        )}
      </section>
    </main>
  );
}
