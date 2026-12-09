"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CloseIcon, MenuIcon } from "./icons";

/**
 * Team page frame. From the `md` breakpoint up the sidebar sits beside the
 * content as before. Below it, the sidebar becomes a drawer opened from a top bar.
 */
export function MobileShell({
  teamName,
  sidebar,
  children,
}: {
  teamName: string;
  sidebar: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Remember which page the drawer was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A dialog opened from the sidebar (status message, out of office) closes first.
      if (e.key === "Escape" && !document.querySelector('[aria-modal="true"]')) setOpenOn(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative flex min-h-0 flex-1">
      {open && (
        <div aria-hidden="true" onClick={() => setOpenOn(null)} className="fixed inset-0 z-30 bg-black/40 md:hidden" />
      )}
      <aside
        id="team-sidebar"
        aria-label="Team sidebar"
        // Any link closes the drawer, including the page you're already on (no route change then).
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpenOn(null);
        }}
        className={`fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] shrink-0 flex-col gap-4 overflow-y-auto border-r border-black/10 bg-background p-4 transition-[transform,visibility] duration-200 dark:border-white/15 md:static md:z-auto md:w-64 md:max-w-none md:translate-x-0 md:visible ${
          open ? "translate-x-0 shadow-xl" : "invisible -translate-x-full"
        }`}
      >
        <button
          onClick={() => setOpenOn(null)}
          aria-label="Close menu"
          className="absolute right-2 top-2 rounded p-1.5 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10 md:hidden"
        >
          <CloseIcon size={18} />
        </button>
        {sidebar}
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-black/10 px-2 py-1.5 dark:border-white/15 md:hidden">
          <button
            onClick={() => setOpenOn(pathname)}
            aria-label="Open menu"
            aria-expanded={open}
            aria-controls="team-sidebar"
            className="rounded p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <MenuIcon size={20} />
          </button>
          <span className="truncate text-sm font-semibold">{teamName}</span>
        </div>
        {children}
      </section>
    </div>
  );
}
