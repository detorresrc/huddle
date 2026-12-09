import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { teamMembers } from "@huddle/db";
import { acceptInvitation } from "@/app/invite-actions";
import { db } from "@/lib/db";
import { findOpenInvitation } from "@/lib/invitations";
import { getSession } from "@/lib/session";
import { AuthShell } from "@/components/auth-shell";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);

  const found = await findOpenInvitation(token);
  if (!found) {
    return (
      <AuthShell>
        <div className="auth-card">
          <h1>This invitation doesn&apos;t work</h1>
          <p role="alert" className="text-sm">It may have expired, or it was already used. Ask the person who invited you to send a new one.</p>
          <Link href="/teams" className="text-link text-sm">Go to your teams</Link>
        </div>
      </AuthShell>
    );
  }

  const [already] = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, found.invitation.teamId), eq(teamMembers.userId, session.user.id)))
    .limit(1);
  if (already) redirect(`/t/${found.teamSlug}`);

  return (
    <AuthShell>
      <form action={acceptInvitation.bind(null, token)} className="auth-card">
        <h1>Join {found.teamName}?</h1>
        <p className="text-sm text-muted">{found.inviterName} invited {found.invitation.email}. You are signed in as {session.user.email}.</p>
        <button className="btn-primary w-full">Join team</button>
      </form>
    </AuthShell>
  );
}
