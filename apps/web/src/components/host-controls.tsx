"use client";

import { useParticipants, useLocalParticipant } from "@livekit/components-react";
import { useState } from "react";
import { UsersIcon } from "./icons";

type Action = { action: "mute" | "remove"; identity: string } | { action: "mute_all" | "end" };

/** Host-only panel inside a call: mute or remove people, mute everyone, end for all. */
export function HostControls({ meetingId }: { meetingId: string }) {
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();

  const others = participants.filter((p) => p.identity !== localParticipant.identity);

  async function run(body: Action, key: string) {
    setBusy(key);
    setMessage(undefined);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/moderate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; muted?: number };
      if (!res.ok) setMessage(data.error ?? "That didn't work. Try again.");
      else if (body.action === "mute_all") setMessage(data.muted ? `Muted ${data.muted} microphone${data.muted === 1 ? "" : "s"}` : "Everyone is already muted");
    } catch {
      setMessage("Network error. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="absolute left-3 top-3 z-50 text-sm text-white">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg bg-neutral-800/90 px-3 py-2 shadow hover:bg-neutral-700"
      >
        <UsersIcon /> Host controls ({participants.length})
      </button>
      {open && (
        <div role="dialog" aria-label="Host controls" className="mt-2 w-80 max-w-[calc(100vw-1.5rem)] space-y-3 rounded-lg bg-neutral-900/95 p-3 shadow-xl ring-1 ring-white/10">
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {others.length === 0 && <li className="opacity-60">No one else is here yet.</li>}
            {others.map((p) => {
              const micOn = p.isMicrophoneEnabled;
              return (
                <li key={p.identity} className="flex items-center gap-2" data-participant={p.name || p.identity}>
                  <span className="flex-1 truncate">{p.name || p.identity}</span>
                  <span className="text-xs opacity-60">{micOn ? "mic on" : "muted"}</span>
                  <button
                    disabled={!micOn || !!busy}
                    onClick={() => run({ action: "mute", identity: p.identity }, `mute:${p.identity}`)}
                    className="rounded bg-neutral-700 px-2 py-1 text-xs hover:bg-neutral-600 disabled:opacity-40"
                  >
                    Mute
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (window.confirm(`Remove ${p.name || "this person"} from the meeting?`)) {
                        void run({ action: "remove", identity: p.identity }, `remove:${p.identity}`);
                      }
                    }}
                    className="rounded bg-neutral-700 px-2 py-1 text-xs text-red-300 hover:bg-neutral-600 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2 border-t border-white/10 pt-3">
            <button
              disabled={!!busy || others.length === 0}
              onClick={() => run({ action: "mute_all" }, "mute_all")}
              className="flex-1 rounded bg-neutral-700 px-2 py-1.5 hover:bg-neutral-600 disabled:opacity-40"
            >
              Mute everyone
            </button>
            <button
              disabled={!!busy}
              onClick={() => {
                if (window.confirm("End the meeting for everyone?")) void run({ action: "end" }, "end");
              }}
              className="flex-1 rounded bg-red-600 px-2 py-1.5 hover:bg-red-700 disabled:opacity-40"
            >
              End for all
            </button>
          </div>
          <p className="text-xs opacity-60">Muted people can unmute themselves.</p>
          {message && <p role="status" className="text-xs text-amber-300">{message}</p>}
        </div>
      )}
    </div>
  );
}
