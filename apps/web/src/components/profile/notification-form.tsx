"use client";

import { useActionState } from "react";
import { updateEmailPreferences, type ProfileState } from "@/app/profile-actions";

export function NotificationForm({ emailMentions, emailEnabled }: { emailMentions: boolean; emailEnabled: boolean }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(updateEmailPreferences, undefined);
  return (
    <form action={action} className="space-y-2">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="emailMentions" defaultChecked={emailMentions} className="mt-0.5" />
        <span>
          Email me when someone mentions me and I haven&apos;t read it after 15 minutes
          <span className="block text-xs opacity-60">At most one email an hour. Later mentions are collected into the next one.</span>
        </span>
      </label>
      {!emailEnabled && <p className="text-xs opacity-60">Email isn&apos;t set up on this server yet, so nothing is sent.</p>}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save"}</button>
        {state?.saved && <span role="status" className="text-sm text-green-700 dark:text-green-400">Saved</span>}
        {state?.error && <span role="alert" className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
