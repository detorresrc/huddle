import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getSession()) redirect(next);
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <AuthForm mode="login" next={next} notice={params.reset ? "Your password was changed. Sign in with the new one." : undefined} />
    </main>
  );
}
