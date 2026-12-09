"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { STATUS_PRESETS } from "@huddle/shared/emoji";
import { MAX_STATUS_LENGTH, type PersonStatus } from "@huddle/shared/events";
import { AVAILABILITY_CHOICES, type PresenceState } from "@huddle/shared/presence";
import { setAvailability, setOutOfOffice, setStatus } from "@/app/status-actions";
import { EmojiPicker } from "./emoji-picker";
import { PencilIcon, SmileIcon } from "./icons";
import { Modal } from "./modal";
import { OutOfOfficeDialog } from "./out-of-office-dialog";
import { PresenceIcon, usePresence, useStatus } from "./presence-provider";

type Clear = "never" | "30m" | "1h" | "2h" | "4h" | "today" | "week";
const CLEAR_LABELS: Record<Clear, string> = {
  never: "Don't clear",
  "30m": "30 minutes",
  "1h": "1 hour",
  "2h": "2 hours",
  "4h": "4 hours",
  today: "Today",
  week: "This week",
};
const MESSAGE_CLEARS: Clear[] = ["never", "30m", "1h", "4h", "today", "week"];
const RESET_CLEARS: Clear[] = ["30m", "1h", "2h", "today", "week", "never"];
const RESET_LABELS: Partial<Record<Clear, string>> = { never: "Never" };

/** When a choice ends, in the browser's own time zone. */
function clearAt(choice: Clear, from = new Date()): string | null {
  const d = new Date(from);
  const minutes = { "30m": 30, "1h": 60, "2h": 120, "4h": 240 } as Partial<Record<Clear, number>>;
  if (choice === "never") return null;
  if (minutes[choice]) return new Date(d.getTime() + minutes[choice]! * 60_000).toISOString();
  if (choice === "week") d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); // the end of this Sunday
  d.setHours(23, 59, 0, 0);
  return d.toISOString();
}

const timeLabel = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const rowClass = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10";

/**
 * The signed-in person's status, like Teams: choose an availability here; the status message
 * and out of office open their own dialogs.
 */
export function StatusMenu({ userId }: { userId: string }) {
  const current = useStatus(userId);
  const me = usePresence(userId);
  const [open, setOpen] = useState(false);
  const [reset, setReset] = useState<Clear>("today");
  const [dialog, setDialog] = useState<"message" | "ooo" | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);

  const hasMessage = !!(current?.emoji || current?.text);
  const ooo = current?.outOfOffice ?? null;
  const oooOn = me.state === "ooo";
  const chosen = current?.availability ?? null;
  const message = hasMessage ? `${current!.emoji ?? "💬"} ${current!.text ?? ""}`.trim() : "Set status message";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  function run(work: () => Promise<{ error?: string }>, close = true) {
    setError(undefined);
    start(async () => {
      const res = await work();
      if (res.error) setError(res.error);
      else if (close) setOpen(false);
    });
  }

  function openDialog(which: "message" | "ooo") {
    setOpen(false);
    setDialog(which);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setError(undefined);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-status-menu
        className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-black/10 px-2 py-1.5 text-left text-xs hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
      >
        <PresenceIcon state={me.state} size={12} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{me.label}</span>
          <span className={`block truncate ${hasMessage ? "" : "opacity-60"}`}>{message}</span>
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Status"
          className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[calc(100dvh-8rem)] space-y-2 overflow-y-auto rounded-xl border border-black/10 bg-background p-2 text-sm shadow-xl dark:border-white/20"
        >
          <div role="radiogroup" aria-label="Availability" className="space-y-0.5">
            {AVAILABILITY_CHOICES.map((c) => {
              const checked = chosen === c.value;
              const state: PresenceState = c.value ?? "available";
              return (
                <button
                  key={c.label}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={pending}
                  onClick={() => run(() => setAvailability(c.value, c.value ? clearAt(reset) : null))}
                  className={`${rowClass} ${checked ? "bg-brand-50 font-medium text-brand-700 hover:bg-brand-50 dark:bg-brand-500/15 dark:text-brand-500" : ""}`}
                >
                  <PresenceIcon state={state} size={12} />
                  <span className="flex-1">{c.value === null ? "Available (automatic)" : c.label}</span>
                  {checked && c.value && (
                    <span className="text-xs font-normal opacity-70" suppressHydrationWarning>
                      {current?.availabilityUntil ? `until ${timeLabel(current.availabilityUntil)}` : "until changed"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <label className="flex items-center justify-between gap-2 px-2 text-xs">
            <span className="opacity-70">Reset after</span>
            <select value={reset} onChange={(e) => setReset(e.target.value as Clear)} className="rounded border border-black/15 bg-background px-1.5 py-0.5 dark:border-white/20">
              {RESET_CLEARS.map((k) => (
                <option key={k} value={k}>{RESET_LABELS[k] ?? CLEAR_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <p className="px-2 text-xs opacity-60">Do not disturb stops push notifications, and mention emails wait.</p>

          <div className="space-y-0.5 border-t border-black/10 pt-2 dark:border-white/15">
            <button type="button" onClick={() => openDialog("message")} className={rowClass}>
              {current?.emoji ? <span aria-hidden="true" className="w-3 text-center text-xs">{current.emoji}</span> : <PencilIcon size={12} />}
              <span className="min-w-0 flex-1">
                <span className="block">{hasMessage ? "Edit status message" : "Set status message"}</span>
                {hasMessage && <span className="block truncate text-xs opacity-60">{current!.text}</span>}
              </span>
            </button>
            <button type="button" onClick={() => openDialog("ooo")} className={rowClass}>
              <PresenceIcon state={ooo ? "ooo" : "offline"} size={12} />
              <span className="min-w-0 flex-1">
                <span className="block">{ooo ? "Edit out of office" : "Schedule out of office"}</span>
                <span className="block truncate text-xs opacity-60" data-ooo-summary suppressHydrationWarning>
                  {!ooo
                    ? "Off"
                    : oooOn
                      ? ooo.end ? `On until ${dayLabel(ooo.end)}` : "On until you turn it off"
                      : `Scheduled from ${dayLabel(ooo.start!)}`}
                </span>
              </span>
            </button>
            {ooo && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => setOutOfOffice({ enabled: false, message: ooo.message, scheduled: false, start: null, end: null }), false)}
                className={`${rowClass} text-xs`}
              >
                <span className="w-3" />
                Turn off out of office
              </button>
            )}
          </div>
          {error && <p role="alert" className="px-2 text-xs text-red-600">{error}</p>}
        </div>
      )}
      {dialog === "message" && <StatusMessageDialog current={current} onClose={() => setDialog(null)} />}
      {dialog === "ooo" && <OutOfOfficeDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Teams' "Set status message": emoji and text, when it clears, and whether to show it in chats. */
function StatusMessageDialog({ current, onClose }: { current: PersonStatus | null; onClose: () => void }) {
  const hasMessage = !!(current?.emoji || current?.text);
  const [emoji, setEmoji] = useState<string | null>(current?.emoji ?? null);
  const [text, setText] = useState(current?.text ?? "");
  const [clear, setClear] = useState<Clear>(current?.expiresAt ? "today" : hasMessage ? "never" : "today");
  const [showWhenMessaged, setShowWhenMessaged] = useState(current?.showWhenMessaged ?? false);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function run(work: () => Promise<{ error?: string }>) {
    setError(undefined);
    start(async () => {
      const res = await work();
      if (res.error) setError(res.error);
      else onClose();
    });
  }

  return (
    <Modal label="Status message" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setStatus({ emoji, text, expiresAt: clearAt(clear), showWhenMessaged }));
        }}
        className="space-y-3 text-sm"
      >
        <h2 className="text-lg font-semibold">Status message</h2>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label={emoji ? `Status emoji ${emoji}. Change` : "Choose a status emoji"}
            onClick={(e) => setPicker(picker ? null : e.currentTarget)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-black/15 text-lg dark:border-white/20"
          >
            {emoji ?? <SmileIcon size={18} className="opacity-50" />}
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
        {picker && <EmojiPicker anchor={picker} label="Choose a status emoji" onPick={setEmoji} onClose={() => setPicker(null)} />}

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
                  className={rowClass}
                >
                  <span>{p.emoji}</span> {p.text}
                  <span className="ml-auto text-xs opacity-50">{CLEAR_LABELS[p.clear]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <label className="flex items-center gap-2">
          <span className="shrink-0 opacity-70">Clear after</span>
          <select value={clear} onChange={(e) => setClear(e.target.value as Clear)} className="input py-1.5">
            {MESSAGE_CLEARS.map((k) => (
              <option key={k} value={k}>{CLEAR_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showWhenMessaged} onChange={(e) => setShowWhenMessaged(e.target.checked)} />
          Show when people message me
        </label>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          {hasMessage && (
            <button type="button" disabled={pending} onClick={() => run(() => setStatus({ emoji: null, text: "", expiresAt: null }))} className="btn-secondary mr-auto">
              Clear
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button disabled={pending} className="btn-primary">Save status</button>
        </div>
      </form>
    </Modal>
  );
}
