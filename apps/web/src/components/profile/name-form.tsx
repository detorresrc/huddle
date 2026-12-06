"use client";

import { useActionState } from "react";
import { updateName, type ProfileState } from "@/app/profile-actions";

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(updateName, undefined);
  return (
    <form action={action} className="space-y-2">
      <label className="block space-y-1 text-sm">
        <span className="opacity-70">Shown to your teams in messages, meetings and the sidebar</span>
        <input name="name" defaultValue={name} required maxLength={80} autoComplete="name" className="input" />
      </label>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save name"}</button>
        {state?.saved && <span role="status" className="text-sm text-green-700 dark:text-green-400">Saved</span>}
        {state?.error && <span role="alert" className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
