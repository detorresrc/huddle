import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { teams } from "@huddle/db";
import { joinTeam } from "@/app/actions";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { AuthShell } from "@/components/auth-shell";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Send signed-out visitors to log in, then back here.
  if (!(await getSession())) redirect(`/login?next=${encodeURIComponent(`/join/${code}`)}`);

  const [team] = await db.select({ name: teams.name }).from(teams).where(eq(teams.inviteCode, code)).limit(1);
  if (!team) notFound();

  return (
    <AuthShell>
      <form action={joinTeam.bind(null, code)} className="auth-card">
        <h1>Join {team.name}?</h1>
        <button className="btn-primary w-full">Join team</button>
      </form>
    </AuthShell>
  );
}
