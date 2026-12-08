"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { STATUS_PRESETS } from "@huddle/shared/emoji";
import { MAX_STATUS_LENGTH } from "@huddle/shared/events";
import { setDoNotDisturb, setStatus } from "@/app/status-actions";
import { EmojiPicker } from "./emoji-picker";
import { useStatus } from "./presence-provider";

type Clear = "never" | "30m" | "1h" | "4h" | "today" | "week";
const CLEAR_LABELS: Record<Clear, string> = {
  never: "Don't clear",
  "30m": "30 minutes",
  "1h": "1 hour",
  "4h": "4 hours",
  today: "Today",
  week: "This week",
};

/** When a choice ends, in the browser's own time zone. */
function clearAt(choice: Clear, from = new Date()): string | null {
  const d = new Date(from);
  switch (choice) {
    case "never":
      return null;
    case "30m":
      return new Date(d.getTime() + 30 * 60_000).toISOString();
    case "1h":
      return new Date(d.getTime() + 60 * 60_000).toISOString();
    case "4h":
      return new Date(d.getTime() + 4 * 60 * 60_000).toISOString();
    case "today":
      d.setHours(23, 59, 0, 0);
      return d.toISOString();
    case "week": {
      // The end of this Sunday.
      d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
      d.setHours(23, 59, 0, 0);
      return d.toISOString();
    }
  }
}

type Pause = "30m" | "1h" | "2h" | "tomorrow";
const PAUSE_LABELS: Record<Pause, string> = { "30m": "30 minutes", "1h": "1 hour", "2h": "2 hours", tomorrow: "Until tomorrow 9:00" };
function pauseUntil(choice: Pause, from = new Date()): string {
  if (choice === "tomorrow") {
    const d = new Date(from);
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d.toISOString();
  }
  const minutes = { "30m": 30, "1h": 60, "2h": 120 }[choice];
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

/** "Set a status" and "Pause notifications", for the signed-in person. */
export function StatusMenu({ userId }: { userId: string }) {
  const current = useStatus(userId);
  const [open, setOpen] = useState(false);
  const [emoji, setEmoji] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [clear, setClear] = useState<Clear>("today");
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);

  function openMenu() {
    setEmoji(current?.emoji ?? null);
    setText(current?.text ?? "");
    setClear(current?.expiresAt ? "today" : current?.emoji || current?.text ? "never" : "today");
    setError(undefined);
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !picker && setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!rootRef.current?.contains(t) && !t.closest('[role="dialog"][aria-label="Choose a status emoji"]')) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, picker]);

  function run(work: () => Promise<{ error?: string }>, close = true) {
    setError(undefined);
    start(async () => {
      const res = await work();
      if (res.error) setError(res.error);
      else if (close) setOpen(false);
    });
  }

  const summary = current?.emoji || current?.text ? `${current.emoji ?? "💬"} ${current.text ?? ""}`.trim() : "Set a status";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-black/10 px-2 py-1.5 text-left text-xs hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
      >
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        {current?.dndUntil && <span title={`Notifications paused until ${timeLabel(current.dndUntil)}`}>🌙</span>}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Status"
          className="absolute inset-x-0 bottom-full z-30 mb-2 space-y-3 rounded-xl border border-black/10 bg-background p-3 text-sm shadow-xl dark:border-white/20"
        >
          <div className="flex gap-2">
            <button
              type="button"
              aria-label={emoji ? `Status emoji ${emoji}. Change` : "Choose a status emoji"}
              onClick={(e) => setPicker(picker ? null : e.currentTarget)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/15 text-lg dark:border-white/20"
            >
              {emoji ?? "🙂"}
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_STATUS_LENGTH}
              placeholder="What's your status?"
              aria-label="Status text"
              className="input"
            />
          </div>
          {picker && (
            <EmojiPicker anchor={picker} label="Choose a status emoji" onPick={setEmoji} onClose={() => setPicker(null)} />
          )}

          {!text && !emoji && (
            <ul aria-label="Suggestions" className="space-y-0.5">
              {STATUS_PRESETS.map((p) => (
                <li key={p.text}>
                  <button
                    type="button"
                    onClick={() => {
                      setEmoji(p.emoji);
                      setText(p.text);
                      setClear(p.clear);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <span>{p.emoji}</span> {p.text}
                    <span className="ml-auto text-xs opacity-50">{CLEAR_LABELS[p.clear]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <label className="flex items-center gap-2">
            <span className="shrink-0 text-xs opacity-70">Clear after</span>
            <select value={clear} onChange={(e) => setClear(e.target.value as Clear)} className="input py-1">
              {(Object.keys(CLEAR_LABELS) as Clear[]).map((k) => (
                <option key={k} value={k}>{CLEAR_LABELS[k]}</option>
              ))}
            </select>
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => setStatus({ emoji, text, expiresAt: clearAt(clear) }))}
              className="btn-primary flex-1 py-1.5"
            >
              Save status
            </button>
            {(current?.emoji || current?.text) && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => setStatus({ emoji: null, text: "", expiresAt: null }))}
                className="rounded-lg border border-black/15 px-3 py-1.5 hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
              >
                Clear
              </button>
            )}
          </div>

          <div className="space-y-1.5 border-t border-black/10 pt-3 dark:border-white/15">
            <p className="text-xs font-medium">Pause notifications</p>
            {current?.dndUntil ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span role="status">🌙 Paused until {timeLabel(current.dndUntil)}</span>
                <button type="button" disabled={pending} onClick={() => run(() => setDoNotDisturb(null), false)} className="underline">
                  Resume
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(PAUSE_LABELS) as Pause[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => setDoNotDisturb(pauseUntil(p)), false)}
                    className="rounded-full border border-black/15 px-2.5 py-1 text-xs hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
                  >
                    {PAUSE_LABELS[p]}
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs opacity-60">While paused you get no push notifications, and mention emails wait. Quiet hours are in your profile.</p>
          </div>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
