"use client";

import { useActionState, useState, useTransition } from "react";
import {
  cancelInvitation,
  changeRole,
  deleteTeam,
  removeMember,
  renameTeam,
  resetInviteLink,
  transferOwnership,
  type TeamState,
} from "@/app/team-actions";

const linkButton = "text-xs underline opacity-80 hover:opacity-100 disabled:opacity-40";

function Feedback({ state }: { state: TeamState }) {
  if (state?.error) return <span role="alert" className="text-xs text-red-600">{state.error}</span>;
  if (state?.ok) return <span role="status" className="text-xs text-green-700 dark:text-green-400">{state.ok}</span>;
  return null;
}

/** Runs one action at a time and keeps its result. */
function useAction() {
  const [state, setState] = useState<TeamState>();
  const [pending, start] = useTransition();
  const run = (work: () => Promise<TeamState>, confirm?: string) => {
    if (confirm && !window.confirm(confirm)) return;
    start(async () => setState(await work()));
  };
  return { state, pending, run };
}

/** Controls on one member's row. What shows depends on the viewer's role and theirs. */
export function MemberControls({
  slug,
  member,
  viewerRole,
  isSelf,
}: {
  slug: string;
  member: { id: string; name: string; role: "owner" | "admin" | "member" };
  viewerRole: "owner" | "admin" | "member";
  isSelf: boolean;
}) {
  const { state, pending, run } = useAction();
  if (isSelf || member.role === "owner") return null;
  const owner = viewerRole === "owner";
  const canRemove = owner || (viewerRole === "admin" && member.role === "member");
  if (!owner && !canRemove) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {owner && (
        <label className="flex items-center gap-1 text-xs">
          <span className="sr-only">Role for {member.name}</span>
          <select
            value={member.role}
            disabled={pending}
            onChange={(e) => run(() => changeRole(slug, member.id, e.target.value as "admin" | "member"))}
            className="rounded border border-black/15 bg-transparent px-1.5 py-0.5 text-xs dark:border-white/20"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
      )}
      {owner && (
        <button
          type="button"
          disabled={pending}
          className={linkButton}
          onClick={() =>
            run(
              () => transferOwnership(slug, member.id),
              `Make ${member.name} the owner of this team? You'll become an admin, and only they can undo this.`,
            )
          }
        >
          Make owner
        </button>
      )}
      {canRemove && (
        <button
          type="button"
          disabled={pending}
          className={`${linkButton} text-red-600`}
          onClick={() =>
            run(
              () => removeMember(slug, member.id),
              `Remove ${member.name} from the team? They lose access to its channels, conversations and meetings right away. Their messages stay.`,
            )
          }
        >
          Remove
        </button>
      )}
      <Feedback state={state} />
    </div>
  );
}

export function ResetInviteLink({ slug }: { slug: string }) {
  const { state, pending, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => resetInviteLink(slug), "Make a new invite link? The current link stops working for anyone who hasn't used it yet.")}
        className="rounded-lg border border-black/15 px-3 py-1.5 text-sm hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10"
      >
        Reset invite link
      </button>
      <Feedback state={state} />
    </div>
  );
}

export function CancelInvitation({ slug, id, email }: { slug: string; id: string; email: string }) {
  const { state, pending, run } = useAction();
  return (
    <span className="flex items-center gap-2">
      <button type="button" disabled={pending} className={linkButton} onClick={() => run(() => cancelInvitation(slug, id), `Cancel the invitation to ${email}?`)}>
        Cancel
      </button>
      <Feedback state={state} />
    </span>
  );
}

export function RenameTeamForm({ slug, name }: { slug: string; name: string }) {
  const [state, action, pending] = useActionState(renameTeam.bind(null, slug), undefined);
  return (
    <form action={action} className="space-y-2">
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Team name</span>
        <input name="name" defaultValue={name} required maxLength={60} className="input" />
      </label>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Rename"}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function DeleteTeamForm({ slug, name }: { slug: string; name: string }) {
  const [state, action, pending] = useActionState(deleteTeam.bind(null, slug), undefined);
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="space-y-2">
      <p className="text-sm">
        Deletes every channel, message, file and meeting in this team, for everyone. This can&apos;t be undone.
      </p>
      <label className="block space-y-1 text-sm">
        <span>
          Type <strong>{name}</strong> to confirm
        </span>
        <input name="confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="input" />
      </label>
      <div className="flex items-center gap-3">
        <button
          disabled={pending || typed.trim() !== name}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
        >
          {pending ? "Deleting…" : "Delete team"}
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}
