"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import type { FormState } from "@/app/actions";

type Person = { id: string; name: string };

// Kept in sync with lib/recurrence.ts (that module is server-side).
const REPEAT_OPTIONS = [
  ["", "Does not repeat"],
  ["daily", "Every day"],
  ["weekdays", "Every weekday (Mon–Fri)"],
  ["weekly", "Every week"],
  ["biweekly", "Every 2 weeks"],
  ["monthly", "Every month"],
] as const;

/** `Date` -> value for <input type="datetime-local"> in the viewer's time zone. */
function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIso(local: string) {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export function MeetingForm({
  action,
  people,
  cancelHref,
  submitLabel,
  initial,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  people: Person[];
  cancelHref: string;
  submitLabel: string;
  initial?: {
    title: string;
    description: string;
    startsAt: string;
    endsAt: string;
    attendeeIds: string[];
    recurrence: string;
    until: string;
    waitingRoom: boolean;
  };
}) {
  const [state, formAction, pending] = useActionState(action, undefined);

  const [start, setStart] = useState(() => {
    if (initial) return toLocalInput(new Date(initial.startsAt));
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return toLocalInput(d);
  });
  const [end, setEnd] = useState(() => {
    if (initial) return toLocalInput(new Date(initial.endsAt));
    const d = new Date();
    d.setHours(d.getHours() + 2, 0, 0, 0);
    return toLocalInput(d);
  });
  const [everyone, setEveryone] = useState(false);
  const [waitingRoom, setWaitingRoom] = useState(initial?.waitingRoom ?? false);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [attendeeIds, setAttendeeIds] = useState<string[]>(initial?.attendeeIds ?? []);
  const [recurrence, setRecurrence] = useState(initial?.recurrence ?? "");
  const [until, setUntil] = useState(initial?.until ?? "");
  // The organizer's zone keeps repeats at the same local time across daylight-saving changes.
  const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");

  // Moving the start moves the end with it, keeping the same length.
  function onStartChange(value: string) {
    const oldStart = new Date(start).getTime();
    const oldEnd = new Date(end).getTime();
    setStart(value);
    const next = new Date(value).getTime();
    if (!Number.isNaN(next) && !Number.isNaN(oldStart) && !Number.isNaN(oldEnd) && oldEnd > oldStart) {
      setEnd(toLocalInput(new Date(next + (oldEnd - oldStart))));
    }
  }

  return (
    <form
      // Submitting through onSubmit (not the action prop) stops React from resetting the
      // form after a validation error, so the user's input stays put.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="mx-auto w-full max-w-xl space-y-4 p-4"
    >
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Title</span>
        <input name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className="input" />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Starts</span>
          <input type="datetime-local" required value={start} onChange={(e) => onStartChange(e.target.value)} className="input" />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Ends</span>
          <input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} className="input" />
        </label>
      </div>
      {/* The server needs absolute times; these carry the browser's local choice as UTC. */}
      <input type="hidden" name="startsAt" value={toIso(start)} />
      <input type="hidden" name="endsAt" value={toIso(end)} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Repeat</span>
          <select name="recurrence" value={recurrence} onChange={(e) => setRecurrence(e.target.value)} className="input">
            {REPEAT_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        {recurrence && (
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Ends on (optional)</span>
            <input type="date" name="until" value={until} onChange={(e) => setUntil(e.target.value)} className="input" />
          </label>
        )}
      </div>
      <input type="hidden" name="timeZone" value={timeZone} />

      <label className="block space-y-1 text-sm">
        <span className="font-medium">Description (optional)</span>
        <textarea name="description" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Invite</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="everyone" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
          Everyone in the team
        </label>
        {!everyone && (
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-black/10 p-2 dark:border-white/20">
            {people.length === 0 && <li className="text-sm opacity-60">No one else is in this team yet.</li>}
            {people.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="attendee"
                    value={p.id}
                    checked={attendeeIds.includes(p.id)}
                    onChange={(e) =>
                      setAttendeeIds((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id)))
                    }
                  />
                  {p.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="waitingRoom" checked={waitingRoom} onChange={(e) => setWaitingRoom(e.target.checked)} className="mt-0.5" />
        <span>
          <span className="font-medium">Waiting room</span>
          <span className="block text-xs opacity-60">Invitees wait until a host lets them in. Hosts (you and team admins) join directly.</span>
        </span>
      </label>

      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : submitLabel}</button>
        <Link href={cancelHref} className="text-sm underline opacity-70">Cancel</Link>
      </div>
    </form>
  );
}
