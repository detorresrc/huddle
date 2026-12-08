"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { loadPinned } from "@/app/chat-actions";
import { toPlainText } from "@/lib/format";
import { Avatar } from "./avatar";
import { PinIcon } from "./icons";

type Pinned = Awaited<ReturnType<typeof loadPinned>>[number];

/** Header button that lists the channel's pinned messages. */
export function PinnedMessages({
  channelId,
  /** Changes whenever a pin is added or removed, so an open list reloads. */
  version,
  onUnpin,
}: {
  channelId: string;
  version: number;
  onUnpin?: (messageId: string) => void;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Pinned[] | null>(null);
  const [error, setError] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadPinned(channelId)
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, channelId, version]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Pinned messages"
        title="Pinned messages"
        className="flex items-center rounded-lg border border-black/15 px-2 py-1 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
      >
        <PinIcon />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Pinned messages"
          className="absolute right-0 top-9 z-20 w-96 max-w-[calc(100vw-1.5rem)] rounded-lg border border-black/10 bg-background shadow-lg dark:border-white/20"
        >
          <h2 className="border-b border-black/10 px-3 py-2 text-sm font-semibold dark:border-white/15">Pinned messages</h2>
          <div className="max-h-96 overflow-y-auto p-1">
            {error && <p role="alert" className="p-3 text-sm text-red-600">Couldn&apos;t load pinned messages. Try again.</p>}
            {!error && items === null && <p className="p-3 text-sm opacity-60">Loading…</p>}
            {items?.length === 0 && (
              <p className="p-3 text-sm opacity-60">Nothing pinned yet. Use the pin button on a message to keep it here for everyone.</p>
            )}
            <ul className="space-y-1">
              {items?.map((p) => (
                <li key={p.id} className="group relative rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                  <Link href={`${pathname}?m=${p.id}`} onClick={() => setOpen(false)} className="flex gap-2 p-2 pr-16">
                    <Avatar name={p.authorName} image={p.authorImage} size={24} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-medium">{p.authorName}</span>
                      <span className="line-clamp-2 break-words opacity-80">
                        {toPlainText(p.body) || (p.fileCount ? `${p.fileCount} file${p.fileCount === 1 ? "" : "s"}` : "")}
                      </span>
                      {p.pinnedByName && <span className="block text-xs opacity-50">Pinned by {p.pinnedByName}</span>}
                    </span>
                  </Link>
                  {onUnpin && (
                    <button
                      onClick={() => {
                        onUnpin(p.id);
                        setItems((list) => list?.filter((x) => x.id !== p.id) ?? null);
                      }}
                      className="absolute right-2 top-2 rounded px-1.5 py-0.5 text-xs underline opacity-70 hover:opacity-100"
                    >
                      Unpin
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
