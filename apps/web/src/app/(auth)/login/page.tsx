import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { signupAvailability } from "@/lib/signup-policy";
import { AuthShell } from "@/components/auth-shell";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getSession()) redirect(next);
  const availability = await signupAvailability(next);
  return (
    <AuthShell>
      <AuthForm mode="login" next={next} signupLink={availability.open || availability.domains.length > 0} notice={params.reset ? "Your password was changed. Sign in with the new one." : undefined} />
    </AuthShell>
  );
}
