import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { signupAvailability } from "@/lib/signup-policy";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getSession()) redirect(next);
  const availability = await signupAvailability(next);

  // Invite-only with no invite: say so, unless some email domains may still register.
  if (!availability.open && availability.domains.length === 0) {
    return (
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
          <h1 className="text-xl font-semibold">Sign-ups are by invitation</h1>
          <p className="text-sm">To create an account, open the invite link a team owner or admin sent you.</p>
          <p className="text-sm opacity-70">
            Already have an account? <Link className="underline" href="/login">Sign in</Link>
          </p>
        </div>
      </main>
    );
  }
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <AuthForm
        mode="signup"
        next={next}
        domainHint={availability.open ? undefined : availability.domains}
        notice={"firstAccount" in availability && availability.firstAccount ? "This is the first account on this server." : undefined}
      />
    </main>
  );
}
