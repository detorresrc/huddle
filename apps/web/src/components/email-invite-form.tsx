"use client";

import { useActionState } from "react";
import { inviteByEmail, type InviteState } from "@/app/invite-actions";

export function EmailInviteForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteByEmail.bind(null, slug), undefined);
  return (
    <form action={action} className="space-y-1">
      <label htmlFor="invite-emails" className="text-xs font-medium">Invite by email</label>
      <div className="flex gap-2">
        <input id="invite-emails" name="emails" placeholder="name@example.com" className="input flex-1 py-1 text-xs" />
        <button disabled={pending} className="btn-primary px-3 py-1 text-xs">{pending ? "…" : "Send"}</button>
      </div>
      <div aria-live="polite" className="text-xs">
        {state?.error && <p role="alert" className="text-red-600">{state.error}</p>}
        {!!state?.sent?.length && <p className="text-green-700 dark:text-green-400">Invited {state.sent.join(", ")}</p>}
        {!!state?.skipped?.length && <p className="opacity-70">Already in the team: {state.skipped.join(", ")}</p>}
        {!!state?.failed?.length && <p className="text-red-600">Could not email {state.failed.join(", ")}. Check the SMTP settings.</p>}
      </div>
    </form>
  );
}
