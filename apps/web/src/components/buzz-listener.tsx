"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { userTopic } from "@huddle/shared/events";
import { triggerBuzz } from "@/lib/buzz-effect";
import { useRealtime } from "./realtime-provider";

type Toast = { id: number; authorName: string; where: string; href: string };

/**
 * Feels incoming buzzes anywhere in the team: shake and sound, plus a pop-up with a link when
 * the buzz came from a conversation you aren't looking at.
 */
export function BuzzListener({ userId, slug }: { userId: string; slug: string }) {
  const { subscribe } = useRealtime();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(
    () =>
      subscribe(userTopic(userId), (event) => {
        if (event.type !== "message.notify" || !event.buzz) return;
        triggerBuzz();
        const href = `/t/${slug}/c/${event.channelId}`;
        if (pathRef.current === href && document.visibilityState === "visible") return;
        const toast = { id: Date.now() + Math.random(), authorName: event.authorName, where: event.where ?? "a conversation", href };
        setToasts((t) => [...t.slice(-2), toast]);
        window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== toast.id)), 8000);
      }),
    [subscribe, userId, slug],
  );

  if (toasts.length === 0) return null;
  return (
    <div aria-live="assertive" className="pointer-events-none fixed inset-x-3 bottom-3 z-[90] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="alert"
          className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border border-amber-500/40 bg-background p-3 shadow-xl"
        >
          <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-lg">
            📳
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">
              {t.authorName} buzzed you!
            </p>
            <p className="truncate text-muted">in {t.where}</p>
          </div>
          <Link
            href={t.href}
            onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
            className="btn-primary shrink-0 px-3 py-1.5"
          >
            Open
          </Link>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
            className="shrink-0 rounded p-1 text-muted hover:text-foreground"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
