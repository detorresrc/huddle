"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { TwoFactorStep } from "./two-factor-step";

export function AuthForm({
  mode,
  next = "/teams",
  notice,
  signupLink = true,
  domainHint,
}: {
  mode: "login" | "signup";
  next?: string;
  notice?: string;
  /** Show "Create an account" on the sign-in form (off when sign-ups need an invite). */
  signupLink?: boolean;
  /** Sign-up: the email domains that may register without an invite. */
  domainHint?: string[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    setPending(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    const { data, error } =
      mode === "signup"
        ? // The page this came from (e.g. an invite link) lets the server check the invitation.
          await authClient.signUp.email({ email, password, name: String(form.get("name")), callbackURL: next })
        : await authClient.signIn.email({ email, password });

    setPending(false);
    if (error) {
      setError(error.message ?? "Something went wrong");
      return;
    }
    // Accounts with two-factor on need a code before the session starts.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsCode(true);
      return;
    }
    finish();
  }

  function finish() {
    router.push(next);
    router.refresh();
  }

  if (needsCode) return <TwoFactorStep onDone={finish} onCancel={() => setNeedsCode(false)} />;

  const nextQuery = next !== "/teams" ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <form onSubmit={onSubmit} className="auth-card">
      <div className="space-y-1.5">
        <h1>{mode === "signup" ? "Create your account" : "Sign in"}</h1>
        <p className="text-sm text-muted">{mode === "signup" ? "Join your team on Huddle." : "Welcome back. Sign in to continue to your teams."}</p>
      </div>
      {notice && <p role="status" className="rounded-lg bg-green-500/10 p-2 text-sm text-green-800 dark:text-green-300">{notice}</p>}
      {mode === "signup" && (
        <input name="name" required placeholder="Full name" autoComplete="name" className="input" />
      )}
      <input name="email" type="email" required placeholder="Email" autoComplete="email" className="input" />
      {domainHint && domainHint.length > 0 && (
        <p className="-mt-2 text-xs opacity-60">Use your {domainHint.map((d) => `@${d}`).join(" or ")} address.</p>
      )}
      <input
        name="password"
        type="password"
        required
        minLength={8}
        placeholder="Password (min 8 characters)"
        autoComplete={mode === "signup" ? "new-password" : "current-password"}
        className="input"
      />
      {mode === "login" && (
        <p className="-mt-2 text-right text-sm">
          <Link className="text-link text-sm" href="/forgot-password">Forgot password?</Link>
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={pending} className="btn-primary w-full">
        {pending ? "Please wait..." : mode === "signup" ? "Sign up" : "Sign in"}
      </button>
      <p className="border-t border-line pt-5 text-center text-sm text-muted">
        {mode === "signup" ? (
          <>Already have an account? <Link className="text-link" href={`/login${nextQuery}`}>Sign in</Link></>
        ) : signupLink ? (
          <>New here? <Link className="text-link" href={`/signup${nextQuery}`}>Create an account</Link></>
        ) : (
          <>New here? Ask a team owner for an invite link.</>
        )}
      </p>
    </form>
  );
}
