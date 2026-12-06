"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    const email = String(new FormData(e.currentTarget).get("email"));
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    // The server answers the same way whether or not the account exists, so this can't be used to find accounts.
    if (error) setError(error.status === 429 ? "Too many requests. Wait a minute and try again." : (error.message ?? "Something went wrong."));
    else setSent(true);
  }

  return (
    <div className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
      <h1 className="text-xl font-semibold">Reset your password</h1>
      {sent ? (
        <p role="status" className="text-sm">
          If an account uses that email, a reset link is on its way. It works for one hour.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <p className="text-sm opacity-70">Enter your account email and we&apos;ll send you a link to choose a new password.</p>
          <input name="email" type="email" required placeholder="Email" autoComplete="email" className="input" />
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button disabled={pending} className="btn-primary w-full">{pending ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <p className="text-sm opacity-70"><Link className="underline" href="/login">Back to sign in</Link></p>
    </div>
  );
}
