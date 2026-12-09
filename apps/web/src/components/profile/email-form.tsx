"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function EmailForm({ email, emailEnabled }: { email: string; emailEnabled: boolean }) {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const newEmail = String(new FormData(e.currentTarget).get("email")).trim().toLowerCase();
    if (newEmail === email.toLowerCase()) {
      setError("That's already your email address");
      return;
    }
    setPending(true);
    setError(undefined);
    const { error } = await authClient.changeEmail({ newEmail, callbackURL: "/profile?email=changed" });
    setPending(false);
    if (error) setError(error.message ?? "Could not change the email address");
    else setSentTo(newEmail);
  }

  if (!emailEnabled) {
    return (
      <div className="space-y-1 text-sm">
        <p>{email}</p>
        <p className="text-muted">Changing your email needs a confirmation email, and email isn&apos;t set up on this server. Ask your administrator.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-3 py-2 text-sm">
        <span className="text-muted">Current address</span>
        <strong className="font-medium">{email}</strong>
      </p>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">New email address</span>
        <input name="email" type="email" required autoComplete="email" className="input" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Sending…" : "Send confirmation link"}</button>
        {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
      </div>
      {sentTo && (
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          We sent a link to {sentTo}. Your email changes when you open it (within 24 hours). Until then, keep signing in with {email}.
        </p>
      )}
    </form>
  );
}
