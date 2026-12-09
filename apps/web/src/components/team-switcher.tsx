"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TeamTile } from "./team-tile";

type Team = { id: string; name: string; slug: string; role: string; unread: number };

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };

/** Top of the sidebar: the current team, and a menu to switch to another one. */
export function TeamSwitcher({ current, teams }: { current: { name: string; slug: string; role: string }; teams: Team[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const others = teams.filter((t) => t.slug !== current.slug);
  const otherUnread = others.some((t) => t.unread > 0);

  useEffect(() => {
    if (!open) return;
    // Focus the first item, so the keyboard can move through the list.
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
      e.preventDefault();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("touchstart", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("touchstart", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = "flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm outline-none hover:bg-black/5 focus:bg-black/5 dark:hover:bg-white/10 dark:focus:bg-white/10";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${current.name}. Switch team`}
        className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:bg-white/10"
      >
        <span className="relative">
          <TeamTile name={current.name} size={36} />
          {otherUnread && (
            <span title="Unread messages in another team" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-background" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold leading-tight">{current.name}</span>
          <span className="block text-xs text-muted">{ROLE_LABEL[current.role] ?? current.role}</span>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-muted">
          <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
        </svg>
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Switch team"
          className="absolute inset-x-0 top-full z-40 mt-1.5 rounded-xl border border-line bg-background p-1.5 shadow-xl"
        >
          <p className="px-2 pb-1 pt-1 text-xs font-medium uppercase tracking-wider text-muted">Your teams</p>
          <div className="max-h-72 overflow-y-auto">
            {teams.map((t) => {
              const isCurrent = t.slug === current.slug;
              return (
                <Link
                  key={t.id}
                  href={`/t/${t.slug}`}
                  role="menuitem"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`${item} ${isCurrent ? "bg-brand-50 dark:bg-brand-500/10" : ""}`}
                >
                  <TeamTile name={t.name} size={28} />
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                  {isCurrent ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="Current team" role="img" className="shrink-0 text-brand-600">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : (
                    t.unread > 0 && (
                      <span aria-label={`${t.unread} unread`} className="shrink-0 rounded-full bg-blue-600 px-1.5 text-xs font-medium text-white">
                        {t.unread > 99 ? "99+" : t.unread}
                      </span>
                    )
                  )}
                </Link>
              );
            })}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <Link href="/teams#new-team" role="menuitem" onClick={() => setOpen(false)} className={item}>
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-dashed border-black/20 text-muted dark:border-white/25">
                +
              </span>
              Create or join a team
            </Link>
            <Link href="/teams" role="menuitem" onClick={() => setOpen(false)} className={item}>
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center text-muted">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
              </span>
              All teams
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
