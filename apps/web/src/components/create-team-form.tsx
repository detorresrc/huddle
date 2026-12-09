"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions";

export function CreateTeamForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input name="name" required minLength={2} maxLength={60} placeholder="Team name" aria-label="Team name" className="input sm:flex-1" />
        <button disabled={pending} className="btn-primary">{pending ? "Creating…" : "Create"}</button>
      </div>
      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
