"use client";

import { useActionState, useState } from "react";
import { addChannelMember, leaveChannel } from "@/app/channel-actions";
import { UsersIcon } from "./icons";

export function ChannelMembers({
  slug,
  channelId,
  members,
  candidates,
}: {
  slug: string;
  channelId: string;
  members: { id: string; name: string }[];
  candidates: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(addChannelMember.bind(null, channelId), undefined);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Members (${members.length})`}
        className="flex items-center gap-1.5 rounded-lg border border-black/15 px-3 py-1 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
      >
        <UsersIcon /> {members.length}
      </button>
      {open && (
        <div role="dialog" aria-label="Channel members" className="absolute right-0 top-9 z-20 w-72 space-y-3 rounded-lg border border-black/10 bg-background p-3 shadow-lg dark:border-white/20">
          <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
            {members.map((m) => (
              <li key={m.id}>{m.name}</li>
            ))}
          </ul>
          {candidates.length > 0 && (
            <form action={action} className="flex gap-2">
              <select name="userId" required defaultValue="" aria-label="Add a person" className="input flex-1">
                <option value="" disabled>Add a person…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <button disabled={pending} className="btn-primary">Add</button>
            </form>
          )}
          {state?.error && <p role="alert" className="text-xs text-red-600">{state.error}</p>}
          <form action={leaveChannel.bind(null, slug, channelId)}>
            <button className="text-xs underline opacity-70 hover:opacity-100">Leave channel</button>
          </form>
        </div>
      )}
    </div>
  );
}
