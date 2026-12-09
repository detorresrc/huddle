"use client";

import { outOfOfficeActive } from "@huddle/shared/presence";
import { PresenceIcon, useStatusLookup } from "./presence-provider";

const until = (iso: string | null) =>
  iso ? ` until ${new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "";

/**
 * Above the message box in a chat with someone: their out of office message, or their status
 * message when they chose "Show when people message me".
 */
export function DmStatusNote({ userId, name }: { userId: string; name: string }) {
  const lookup = useStatusLookup();
  const { status, now } = lookup(userId);
  if (!status) return null;
  if (outOfOfficeActive(status, now)) {
    const o = status.outOfOffice!;
    return (
      <div role="note" aria-label={`${name} is out of office`} data-ooo-note className="mx-3 mb-1 flex gap-2 rounded-lg border border-fuchsia-600/30 bg-fuchsia-500/10 px-3 py-2 text-sm">
        <PresenceIcon state="ooo" size={14} className="mt-0.5" />
        <div className="min-w-0">
          <p className="font-medium" suppressHydrationWarning>
            {name} is out of office{until(o.end)}
          </p>
          {o.message && <p className="whitespace-pre-line break-words text-foreground/80">{o.message}</p>}
        </div>
      </div>
    );
  }
  if (status.showWhenMessaged && (status.emoji || status.text)) {
    return (
      <div role="note" aria-label={`${name}'s status`} data-status-note className="mx-3 mb-1 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
        <span aria-hidden="true">{status.emoji ?? "💬"}</span>
        <p className="min-w-0 break-words">
          <span className="font-medium">{name}:</span> {status.text}
        </p>
      </div>
    );
  }
  return null;
}

/** In the message box: people @mentioned in the draft who are out of office, with their message. */
export function MentionedOutOfOffice({ text, people }: { text: string; people: { id: string; name: string }[] }) {
  const lookup = useStatusLookup();
  if (!text.includes("@")) return null;
  const away = people
    .filter((p) => text.includes(`@${p.name}`))
    .map((p) => ({ ...p, ...lookup(p.id) }))
    .filter((p) => outOfOfficeActive(p.status, p.now));
  if (away.length === 0) return null;
  return (
    <ul aria-label="Mentioned people who are out of office" className="mb-2 space-y-1">
      {away.map((p) => (
        <li key={p.id} data-ooo-mention className="flex gap-2 rounded-lg bg-fuchsia-500/10 px-3 py-1.5 text-xs">
          <PresenceIcon state="ooo" size={12} className="mt-0.5" />
          <span className="min-w-0 break-words">
            <span className="font-medium" suppressHydrationWarning>
              {p.name} is out of office{until(p.status!.outOfOffice!.end)}.
            </span>{" "}
            {p.status!.outOfOffice!.message}
          </span>
        </li>
      ))}
    </ul>
  );
}
