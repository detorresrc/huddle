"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const newPassword = String(form.get("password"));
    if (newPassword !== String(form.get("confirm"))) {
      setError("The passwords don't match");
      return;
    }
    setPending(true);
    setError(undefined);
    const { error } = await authClient.resetPassword({ newPassword, token });
    setPending(false);
    if (error) {
      setError(error.code === "INVALID_TOKEN" ? "This link has expired or was already used. Request a new one." : (error.message ?? "Could not reset the password"));
      return;
    }
    router.push("/login?reset=1");
  }

  return (
    <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
      <h1 className="text-xl font-semibold">Choose a new password</h1>
      <input name="password" type="password" required minLength={8} placeholder="New password (min 8 characters)" autoComplete="new-password" className="input" />
      <input name="confirm" type="password" required minLength={8} placeholder="Repeat new password" autoComplete="new-password" className="input" />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error} {error.includes("Request a new one") && <Link className="underline" href="/forgot-password">Request a new link</Link>}
        </p>
      )}
      <button disabled={pending} className="btn-primary w-full">{pending ? "Saving…" : "Set new password"}</button>
    </form>
  );
}
