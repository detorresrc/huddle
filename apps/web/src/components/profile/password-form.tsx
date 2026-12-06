"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function PasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const currentPassword = String(form.get("current"));
    const newPassword = String(form.get("new"));
    setDone(false);
    if (newPassword !== String(form.get("confirm"))) {
      setError("The new passwords don't match");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a password different from your current one");
      return;
    }
    setPending(true);
    setError(undefined);
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: form.get("signOutOthers") === "on",
    });
    setPending(false);
    if (error) {
      setError(error.code === "INVALID_PASSWORD" ? "Your current password is wrong" : (error.message ?? "Could not change the password"));
      return;
    }
    formEl.reset();
    setDone(true);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2">
      <input name="current" type="password" required placeholder="Current password" aria-label="Current password" autoComplete="current-password" className="input" />
      <input name="new" type="password" required minLength={8} placeholder="New password (min 8 characters)" aria-label="New password" autoComplete="new-password" className="input" />
      <input name="confirm" type="password" required minLength={8} placeholder="Repeat new password" aria-label="Repeat new password" autoComplete="new-password" className="input" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="signOutOthers" defaultChecked /> Sign out my other devices
      </label>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Change password"}</button>
        {done && <span role="status" className="text-sm text-green-700 dark:text-green-400">Password changed</span>}
        {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
      </div>
    </form>
  );
}
