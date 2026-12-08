"use client";

import { useEffect, useRef, useState } from "react";
import { loadMessageHistory } from "@/app/chat-actions";
import { FormattedBody } from "./formatted-body";

type History = NonNullable<Awaited<ReturnType<typeof loadMessageHistory>>>;

const when = (iso: string) =>
  new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The "(edited)" label; clicking it shows the message's earlier versions. */
export function EditedLabel({ channelId, messageId, editedAt }: { channelId: string; messageId: string; editedAt: string }) {
  const [open, setOpen] = useState(false);
  // Opens upward when the message is near the bottom of its (scrolling) list.
  const [upward, setUpward] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadMessageHistory(channelId, messageId)
      .then((h) => {
        if (!cancelled) {
          if (h) setHistory(h);
          else setError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, channelId, messageId, editedAt]);

  return (
    <span ref={rootRef} className="relative">
      <button
        type="button"
        onClick={(e) => {
          if (!open) {
            const r = e.currentTarget.getBoundingClientRect();
            const box = e.currentTarget.closest("ul")?.getBoundingClientRect();
            const below = (box?.bottom ?? window.innerHeight) - r.bottom;
            const above = r.top - (box?.top ?? 0);
            setUpward(below < 320 && above > below);
          }
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        title={`Edited ${when(editedAt)}. Show earlier versions`}
        className="text-xs opacity-50 hover:underline hover:opacity-80"
        suppressHydrationWarning
      >
        (edited)
      </button>
      {open && (
        <span
          role="dialog"
          aria-label="Edit history"
          className={`absolute left-0 z-30 block ${upward ? "bottom-5" : "top-5"} w-80 max-w-[calc(100vw-4rem)] rounded-lg border border-black/10 bg-background p-2 text-left shadow-lg dark:border-white/20`}
        >
          <span className="block px-1 pb-1 text-xs font-semibold">Edit history</span>
          {error && <span role="alert" className="block p-1 text-xs text-red-600">Couldn&apos;t load the history.</span>}
          {!history && !error && <span className="block p-1 text-xs opacity-60">Loading…</span>}
          {history && (
            <ol className="max-h-72 space-y-2 overflow-y-auto">
              {history.versions.map((v, i) => (
                <li key={i} className={`rounded-md p-1.5 ${v.current ? "bg-blue-500/10" : "bg-black/5 dark:bg-white/5"}`}>
                  <span className="block text-xs opacity-60" suppressHydrationWarning>
                    {v.current ? "Current" : i === history.versions.length - 1 && !history.partial ? "Original" : "Earlier"} · {when(v.at)}
                  </span>
                  {v.body ? <FormattedBody body={v.body} /> : <span className="text-sm italic opacity-60">(no text)</span>}
                </li>
              ))}
            </ol>
          )}
          {history?.partial && (
            <span className="mt-1 block px-1 text-xs opacity-60">Earlier versions of this message weren&apos;t kept. History starts with edits made after this update.</span>
          )}
        </span>
      )}
    </span>
  );
}
