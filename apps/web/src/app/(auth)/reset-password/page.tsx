import Link from "next/link";
import { ResetPasswordForm } from "@/components/reset-password-form";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      {token && !error ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
          <h1 className="text-xl font-semibold">This link doesn&apos;t work</h1>
          <p role="alert" className="text-sm">Reset links expire after one hour and can be used once.</p>
          <Link href="/forgot-password" className="btn-primary inline-block">Request a new link</Link>
        </div>
      )}
    </main>
  );
}
