"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { addChannelMember, leaveChannel, removeChannelMember } from "@/app/channel-actions";
import { UsersIcon } from "./icons";
import { StatusBadge, StatusDot } from "./presence-provider";

export function ChannelMembers({
  slug,
  channelId,
  members,
  candidates,
  currentUserId,
  canRemove,
  leaveLabel,
}: {
  slug: string;
  channelId: string;
  members: { id: string; name: string }[];
  candidates: { id: string; name: string }[];
  currentUserId: string;
  /** Channel creators and team owners/admins can remove people from private channels. */
  canRemove: boolean;
  leaveLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(addChannelMember.bind(null, channelId), undefined);
  const [removing, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string>();

  function remove(member: { id: string; name: string }) {
    if (!window.confirm(`Remove ${member.name} from this channel?`)) return;
    startRemove(async () => {
      const res = await removeChannelMember(channelId, member.id);
      setRemoveError(res?.error);
      if (!res?.error) router.refresh();
    });
  }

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
        <div role="dialog" aria-label="Channel members" className="absolute right-0 top-9 z-20 w-72 max-w-[calc(100vw-1.5rem)] space-y-3 rounded-lg border border-black/10 bg-background p-3 shadow-lg dark:border-white/20">
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2" data-member={m.name}>
                <span className="flex min-w-0 items-center gap-2"><StatusDot userId={m.id} /><span className="truncate">{m.name}{m.id === currentUserId ? " (you)" : ""}</span><StatusBadge userId={m.id} /></span>
                {canRemove && m.id !== currentUserId && (
                  <button disabled={removing} onClick={() => remove(m)} className="text-xs text-red-600 underline disabled:opacity-50">
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {removeError && <p role="alert" className="text-xs text-red-600">{removeError}</p>}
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
            <button className="text-xs underline opacity-70 hover:opacity-100">{leaveLabel}</button>
          </form>
        </div>
      )}
    </div>
  );
}
