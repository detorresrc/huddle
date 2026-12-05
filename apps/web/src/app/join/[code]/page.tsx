import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { teams } from "@huddle/db";
import { joinTeam } from "@/app/actions";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Send signed-out visitors to log in, then back here.
  if (!(await getSession())) redirect(`/login?next=${encodeURIComponent(`/join/${code}`)}`);

  const [team] = await db.select({ name: teams.name }).from(teams).where(eq(teams.inviteCode, code)).limit(1);
  if (!team) notFound();

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <form action={joinTeam.bind(null, code)} className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
        <h1 className="text-xl font-semibold">Join {team.name}?</h1>
        <button className="btn-primary w-full">Join team</button>
      </form>
    </main>
  );
}
