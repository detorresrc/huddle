import Link from "next/link";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { AuthShell } from "@/components/auth-shell";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return (
    <AuthShell>
      {token && !error ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="auth-card">
          <h1>This link doesn&apos;t work</h1>
          <p role="alert" className="text-sm">Reset links expire after one hour and can be used once.</p>
          <Link href="/forgot-password" className="btn-primary inline-block">Request a new link</Link>
        </div>
      )}
    </AuthShell>
  );
}
