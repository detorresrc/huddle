"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function AuthForm({ mode, next = "/teams" }: { mode: "login" | "signup"; next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    setPending(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    const { error } =
      mode === "signup"
        ? await authClient.signUp.email({ email, password, name: String(form.get("name")) })
        : await authClient.signIn.email({ email, password });

    setPending(false);
    if (error) {
      setError(error.message ?? "Something went wrong");
      return;
    }
    router.push(next);
    router.refresh();
  }

  const nextQuery = next !== "/teams" ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-black/10 p-6 dark:border-white/15">
      <h1 className="text-xl font-semibold">{mode === "signup" ? "Create your account" : "Sign in"}</h1>
      {mode === "signup" && (
        <input name="name" required placeholder="Full name" autoComplete="name" className="input" />
      )}
      <input name="email" type="email" required placeholder="Email" autoComplete="email" className="input" />
      <input
        name="password"
        type="password"
        required
        minLength={8}
        placeholder="Password (min 8 characters)"
        autoComplete={mode === "signup" ? "new-password" : "current-password"}
        className="input"
      />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={pending} className="btn-primary w-full">
        {pending ? "Please wait..." : mode === "signup" ? "Sign up" : "Sign in"}
      </button>
      <p className="text-sm opacity-70">
        {mode === "signup" ? (
          <>Already have an account? <Link className="underline" href={`/login${nextQuery}`}>Sign in</Link></>
        ) : (
          <>New here? <Link className="underline" href={`/signup${nextQuery}`}>Create an account</Link></>
        )}
      </p>
    </form>
  );
}
