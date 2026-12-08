"use client";

import { useEffect, useState } from "react";
import { Avatar } from "./avatar";

type Waiting = { userId: string; name: string; image: string | null; since: string };

const POLL_MS = 3000;

/** For hosts in a call with a waiting room: who is waiting, with Admit and Deny. */
export function LobbyPanel({ meetingId }: { meetingId: string }) {
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`/api/meetings/${meetingId}/lobby`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { waiting?: Waiting[] } | null) => {
          if (!cancelled && data?.waiting) setWaiting(data.waiting);
        })
        .catch(() => {});
    void load();
    const id = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [meetingId]);

  async function act(body: { action: "admit" | "deny"; userId: string } | { action: "admit_all" }) {
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/lobby`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { waiting?: Waiting[]; error?: string };
      if (!res.ok) setError(data.error ?? "That didn't work. Try again.");
      else if (data.waiting) setWaiting(data.waiting);
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (waiting.length === 0) return null;
  return (
    <section
      aria-label="Waiting room"
      aria-live="polite"
      className="absolute left-1/2 top-14 z-50 w-96 md:top-3 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 space-y-2 rounded-lg bg-neutral-900/95 p-3 text-sm text-white shadow-xl ring-1 ring-amber-400/40"
    >
      <h2 className="font-medium">
        {waiting.length === 1 ? "Someone is waiting to join" : `${waiting.length} people are waiting to join`}
      </h2>
      <ul className="max-h-48 space-y-1.5 overflow-y-auto">
        {waiting.map((w) => (
          <li key={w.userId} className="flex items-center gap-2" data-waiting={w.name}>
            <Avatar name={w.name} image={w.image} size={24} />
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            <button
              disabled={busy}
              onClick={() => act({ action: "admit", userId: w.userId })}
              className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium hover:bg-blue-700 disabled:opacity-40"
            >
              Admit
            </button>
            <button
              disabled={busy}
              onClick={() => act({ action: "deny", userId: w.userId })}
              className="rounded bg-neutral-700 px-2.5 py-1 text-xs hover:bg-neutral-600 disabled:opacity-40"
            >
              Deny
            </button>
          </li>
        ))}
      </ul>
      {waiting.length > 1 && (
        <button
          disabled={busy}
          onClick={() => act({ action: "admit_all" })}
          className="w-full rounded bg-neutral-700 px-2 py-1.5 text-xs hover:bg-neutral-600 disabled:opacity-40"
        >
          Admit everyone
        </button>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </section>
  );
}
