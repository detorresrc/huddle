"use client";

import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

type Stage =
  | { name: "idle" }
  | { name: "password"; purpose: "enable" | "disable" | "codes" }
  | { name: "scan"; qr: string; secret: string; backupCodes: string[] }
  | { name: "codes"; backupCodes: string[]; fresh: boolean };

/** Splits the 32-character secret into groups of four so it can be typed into an app by hand. */
const groupSecret = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

function BackupCodes({ codes }: { codes: string[] }) {
  const text = codes.join("\n");
  return (
    <div className="space-y-2">
      <ul aria-label="Backup codes" className="grid grid-cols-2 gap-1 rounded-lg bg-black/5 p-3 font-mono text-sm dark:bg-white/10">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => void navigator.clipboard?.writeText(text)} className="underline">Copy</button>
        <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Huddle backup codes\n\n${text}\n`)}`} download="huddle-backup-codes.txt" className="underline">
          Download
        </a>
      </div>
    </div>
  );
}

export function TwoFactorSettings({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const fail = (e: { code?: string; message?: string } | null | undefined, fallback: string) =>
    setError(e?.code === "INVALID_PASSWORD" ? "Wrong password" : (e?.message ?? fallback));

  async function submitPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (stage.name !== "password") return;
    const password = String(new FormData(e.currentTarget).get("password"));
    setPending(true);
    setError(undefined);
    try {
      if (stage.purpose === "enable") {
        const { data, error } = await authClient.twoFactor.enable({ password });
        if (error || !data || !("totpURI" in data)) return fail(error, "Could not start setup");
        const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
        const qr = await QRCode.toDataURL(data.totpURI, { margin: 1, width: 200 });
        setStage({ name: "scan", qr, secret, backupCodes: data.backupCodes });
      } else if (stage.purpose === "disable") {
        const { error } = await authClient.twoFactor.disable({ password });
        if (error) return fail(error, "Could not turn off two-factor authentication");
        setStage({ name: "idle" });
        router.refresh();
      } else {
        const { data, error } = await authClient.twoFactor.generateBackupCodes({ password });
        if (error || !data) return fail(error, "Could not create new backup codes");
        setStage({ name: "codes", backupCodes: data.backupCodes, fresh: false });
      }
    } finally {
      setPending(false);
    }
  }

  async function confirmCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (stage.name !== "scan") return;
    const code = String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "");
    setPending(true);
    setError(undefined);
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (error) return setError(error.status === 429 ? "Too many tries. Wait a moment and try again." : "That code didn't match. Check your app and try again.");
    setStage({ name: "codes", backupCodes: stage.backupCodes, fresh: true });
  }

  if (stage.name === "password") {
    const label = { enable: "Continue", disable: "Turn off", codes: "Create new codes" }[stage.purpose];
    return (
      <form onSubmit={submitPassword} className="space-y-2">
        <p className="text-sm">Enter your password to continue.</p>
        <input name="password" type="password" required autoFocus autoComplete="current-password" aria-label="Password" placeholder="Password" className="input" />
        <div className="flex items-center gap-3">
          <button disabled={pending} className={stage.purpose === "disable" ? "rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50" : "btn-primary"}>
            {pending ? "Please wait…" : label}
          </button>
          <button type="button" onClick={() => { setStage({ name: "idle" }); setError(undefined); }} className="text-sm underline opacity-70">Cancel</button>
          {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
        </div>
      </form>
    );
  }

  if (stage.name === "scan") {
    return (
      <form onSubmit={confirmCode} className="space-y-3">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, …).</li>
          <li>Scan this QR code, or enter the key by hand.</li>
          <li>Type the 6-digit code the app shows.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={stage.qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-lg bg-white p-1" />
          <div className="text-sm">
            <p className="opacity-70">Key</p>
            <code className="select-all font-mono">{groupSecret(stage.secret)}</code>
          </div>
        </div>
        <input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="123456" aria-label="6-digit code" className="input max-w-40 font-mono tracking-widest" />
        <div className="flex items-center gap-3">
          <button disabled={pending} className="btn-primary">{pending ? "Checking…" : "Turn on"}</button>
          <button type="button" onClick={() => setStage({ name: "idle" })} className="text-sm underline opacity-70">Cancel</button>
          {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
        </div>
      </form>
    );
  }

  if (stage.name === "codes") {
    return (
      <div className="space-y-3">
        {stage.fresh && <p role="status" className="text-sm text-green-700 dark:text-green-400">Two-factor authentication is on.</p>}
        <p className="text-sm">
          Save these backup codes somewhere safe. Each one works once, if you lose your phone.
          {!stage.fresh && " Your old backup codes no longer work."}
        </p>
        <BackupCodes codes={stage.backupCodes} />
        <button onClick={() => { setStage({ name: "idle" }); router.refresh(); }} className="btn-primary">I&apos;ve saved them</button>
      </div>
    );
  }

  return enabled ? (
    <div className="space-y-3">
      <p className="text-sm">
        <span className="font-medium text-green-700 dark:text-green-400">On.</span> Signing in asks for a code from your authenticator app.
      </p>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => setStage({ name: "password", purpose: "codes" })} className="rounded-lg border border-black/15 px-4 py-2 text-sm hover:bg-black/5 dark:border-white/20">
          New backup codes
        </button>
        <button onClick={() => setStage({ name: "password", purpose: "disable" })} className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-600 hover:bg-red-500/10">
          Turn off
        </button>
      </div>
    </div>
  ) : (
    <div className="space-y-3">
      <p className="text-sm opacity-80">Off. Add a second step to sign-in: a code from an authenticator app on your phone.</p>
      <button onClick={() => setStage({ name: "password", purpose: "enable" })} className="btn-primary">Turn on two-factor authentication</button>
    </div>
  );
}
