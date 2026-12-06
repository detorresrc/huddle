import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { teamMembers } from "@huddle/db";
import { acceptInvitation } from "@/app/invite-actions";
import { db } from "@/lib/db";
import { findOpenInvitation } from "@/lib/invitations";
import { getSession } from "@/lib/session";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);

  const found = await findOpenInvitation(token);
  if (!found) {
    return (
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
          <h1 className="text-xl font-semibold">This invitation doesn&apos;t work</h1>
          <p role="alert" className="text-sm">It may have expired, or it was already used. Ask the person who invited you to send a new one.</p>
          <Link href="/teams" className="text-sm underline">Go to your teams</Link>
        </div>
      </main>
    );
  }

  const [already] = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, found.invitation.teamId), eq(teamMembers.userId, session.user.id)))
    .limit(1);
  if (already) redirect(`/t/${found.teamSlug}`);

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <form action={acceptInvitation.bind(null, token)} className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
        <h1 className="text-xl font-semibold">Join {found.teamName}?</h1>
        <p className="text-sm opacity-70">{found.inviterName} invited {found.invitation.email}. You are signed in as {session.user.email}.</p>
        <button className="btn-primary w-full">Join team</button>
      </form>
    </main>
  );
}
