"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MAX_POLL_OPTION_LENGTH, MAX_POLL_OPTIONS, type MessageDTO } from "@huddle/shared/events";
import { createPoll, forwardMessage, forwardTargets, remindMe } from "@/app/extra-actions";
import { toPlainText } from "@/lib/format";
import { ChannelIcon, CloseIcon, UsersIcon } from "./icons";

/** A centred dialog on desktop, a bottom sheet on phones. Escape or tapping outside closes it. */
function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, textarea, button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-background p-5 shadow-2xl sm:max-w-md sm:rounded-2xl">
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function PollDialog({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    const res = await createPoll(channelId, { question, options, multiple });
    setBusy(false);
    if (res.error) setError(res.error);
    else onClose();
  }

  return (
    <Modal label="Create a poll" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-lg font-semibold">Create a poll</h2>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Question</span>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} required placeholder="Dinner Saturday or Sunday?" className="input" />
        </label>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Options</legend>
          {options.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={o}
                onChange={(e) => setOptions((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                maxLength={MAX_POLL_OPTION_LENGTH}
                placeholder={`Option ${i + 1}`}
                aria-label={`Option ${i + 1}`}
                className="input"
              />
              {options.length > 2 && (
                <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setOptions((list) => list.filter((_, j) => j !== i))} className="btn-secondary px-3">
                  <CloseIcon size={14} />
                </button>
              )}
            </div>
          ))}
          {options.length < MAX_POLL_OPTIONS && (
            <button type="button" onClick={() => setOptions((list) => [...list, ""])} className="text-link text-sm">
              + Add option
            </button>
          )}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} /> Let people choose more than one
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button disabled={busy} className="btn-primary">{busy ? "Posting…" : "Post poll"}</button>
        </div>
      </form>
    </Modal>
  );
}

type Target = { id: string; label: string; kind: string };

export function ForwardDialog({ slug, message, onClose }: { slug: string; message: MessageDTO; onClose: () => void }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  useEffect(() => {
    forwardTargets(slug).then(setTargets).catch(() => setError("Couldn't load your conversations"));
  }, [slug]);

  const shown = useMemo(
    () => (targets ?? []).filter((t) => t.label.toLowerCase().includes(query.trim().toLowerCase())),
    [targets, query],
  );
  const preview = toPlainText(message.body) || (message.files.length ? `${message.files.length} attachment${message.files.length === 1 ? "" : "s"}` : "");

  async function send() {
    if (!chosen) return;
    setBusy(true);
    setError(undefined);
    const res = await forwardMessage(message.channelId, message.id, chosen, comment);
    setBusy(false);
    if (res.error) setError(res.error);
    else setDone(targets?.find((t) => t.id === chosen)?.label ?? "the conversation");
  }

  return (
    <Modal label="Forward message" onClose={onClose}>
      {done ? (
        <div className="space-y-4">
          <p role="status" className="text-sm">Forwarded to <strong>{done}</strong>.</p>
          <div className="flex justify-end"><button type="button" onClick={onClose} className="btn-primary">Done</button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Forward message</h2>
          <blockquote className="line-clamp-3 rounded-lg border-l-4 border-line bg-surface px-3 py-2 text-sm">
            <span className="block text-xs font-semibold text-muted">{message.forwardedFromName ?? message.authorName}</span>
            {preview}
          </blockquote>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a channel or person" aria-label="Find a channel or person" className="input" />
          <ul aria-label="Forward to" className="max-h-56 space-y-0.5 overflow-y-auto">
            {targets === null && !error && <li className="p-2 text-sm text-muted">Loading…</li>}
            {targets && shown.length === 0 && <li className="p-2 text-sm text-muted">No matches.</li>}
            {shown.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={chosen === t.id}
                  onClick={() => setChosen(t.id)}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${chosen === t.id ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-500" : "hover:bg-black/5 dark:hover:bg-white/10"}`}
                >
                  <span aria-hidden="true" className="flex w-4 justify-center text-muted">
                    {t.kind === "dm" ? "@" : t.kind === "group" ? <UsersIcon size={14} /> : t.kind === "private" ? <ChannelIcon type="private" size={14} /> : null}
                  </span>
                  <span className="truncate">{t.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Add a comment (optional)" aria-label="Comment" className="input resize-none" />
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="button" disabled={!chosen || busy} onClick={() => void send()} className="btn-primary">{busy ? "Forwarding…" : "Forward"}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** When each "Remind me" choice falls, in the browser's own time zone. */
export function reminderChoices(now = new Date()) {
  const at = (d: Date) => d.toISOString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const monday = new Date(now);
  monday.setDate(now.getDate() + (((8 - now.getDay()) % 7) || 7));
  monday.setHours(9, 0, 0, 0);
  return [
    { label: "In 20 minutes", at: at(new Date(now.getTime() + 20 * 60_000)) },
    { label: "In 1 hour", at: at(new Date(now.getTime() + 60 * 60_000)) },
    { label: "In 3 hours", at: at(new Date(now.getTime() + 3 * 60 * 60_000)) },
    { label: "Tomorrow at 9:00", at: at(tomorrow) },
    { label: "Next Monday at 9:00", at: at(monday) },
  ];
}

export function RemindDialog({ message, onClose }: { message: MessageDTO; onClose: () => void }) {
  const [choices] = useState(() => reminderChoices());
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  async function pick(at: string) {
    setBusy(true);
    setError(undefined);
    const res = await remindMe(message.channelId, message.id, at);
    setBusy(false);
    if (res.error) setError(res.error);
    else setDone(new Date(at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));
  }

  return (
    <Modal label="Remind me" onClose={onClose}>
      {done ? (
        <div className="space-y-4">
          <p role="status" className="text-sm">I&apos;ll remind you <strong>{done}</strong>. Upcoming reminders are listed on the Saved page.</p>
          <div className="flex justify-end"><button type="button" onClick={onClose} className="btn-primary">Done</button></div>
        </div>
      ) : (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Remind me about this</h2>
          <ul className="space-y-1">
            {choices.map((c) => (
              <li key={c.label}>
                <button type="button" disabled={busy} onClick={() => void pick(c.at)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10">
                  <span>{c.label}</span>
                  <span className="text-xs text-muted" suppressHydrationWarning>
                    {new Date(c.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (custom) void pick(new Date(custom).toISOString());
            }}
            className="flex gap-2 border-t border-line pt-3"
          >
            <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Pick a date and time" className="input" />
            <button disabled={!custom || busy} className="btn-primary">Set</button>
          </form>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
