import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { signupAvailability } from "@/lib/signup-policy";
import { AuthShell } from "@/components/auth-shell";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getSession()) redirect(next);
  const availability = await signupAvailability(next);

  // Invite-only with no invite: say so, unless some email domains may still register.
  if (!availability.open && availability.domains.length === 0) {
    return (
      <AuthShell>
        <div className="auth-card">
          <h1>Sign-ups are by invitation</h1>
          <p className="text-sm">To create an account, open the invite link a team owner or admin sent you.</p>
          <p className="text-sm text-muted">
            Already have an account? <Link className="text-link" href="/login">Sign in</Link>
          </p>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <AuthForm
        mode="signup"
        next={next}
        domainHint={availability.open ? undefined : availability.domains}
        notice={"firstAccount" in availability && availability.firstAccount ? "This is the first account on this server." : undefined}
      />
    </AuthShell>
  );
}
