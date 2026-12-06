"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Second sign-in step for accounts with two-factor authentication on. */
export function TwoFactorStep({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [useBackup, setUseBackup] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const code = String(form.get("code")).trim();
    const trustDevice = form.get("trust") === "on";
    setPending(true);
    setError(undefined);
    const { error } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, ""), trustDevice });
    setPending(false);
    if (!error) return onDone();
    if (error.code === "ACCOUNT_TEMPORARILY_LOCKED") setError("Too many wrong codes. Two-factor sign-in is locked for a while; try again later.");
    else if (error.status === 429) setError("Too many tries. Wait a moment and try again.");
    else if (error.code === "INVALID_TWO_FACTOR_COOKIE") setError("This sign-in has expired. Cancel and sign in again.");
    else setError(useBackup ? "That backup code didn't work. Each code works only once." : "That code didn't match. Check your app and try again.");
  }

  return (
    <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
      <h1 className="text-xl font-semibold">Two-factor authentication</h1>
      <p className="text-sm opacity-80">
        {useBackup ? "Enter one of your backup codes." : "Enter the 6-digit code from your authenticator app."}
      </p>
      <input
        key={useBackup ? "backup" : "totp"}
        name="code"
        required
        autoFocus
        autoComplete="one-time-code"
        inputMode={useBackup ? "text" : "numeric"}
        placeholder={useBackup ? "Backup code" : "123456"}
        aria-label={useBackup ? "Backup code" : "6-digit code"}
        className="input font-mono tracking-widest"
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="trust" /> Don&apos;t ask again on this device for 30 days
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={pending} className="btn-primary w-full">{pending ? "Checking…" : "Verify"}</button>
      <div className="flex justify-between text-sm">
        <button type="button" onClick={() => { setUseBackup((b) => !b); setError(undefined); }} className="underline opacity-70">
          {useBackup ? "Use authenticator app" : "Use a backup code"}
        </button>
        <button type="button" onClick={onCancel} className="underline opacity-70">Cancel</button>
      </div>
    </form>
  );
}
