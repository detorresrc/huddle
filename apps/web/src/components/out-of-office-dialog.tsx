"use client";

import { useEffect, useState } from "react";
import { MAX_OUT_OF_OFFICE_LENGTH } from "@huddle/shared/presence";
import { myOutOfOffice, setOutOfOffice } from "@/app/status-actions";
import { Modal } from "./modal";

/** ISO → the value a datetime-local input wants, in the browser's time zone. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

/** Teams' "Schedule out of office": a message, on until turned off or only during a time period. */
export function OutOfOfficeDialog({ onClose }: { onClose: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState("");
  const [scheduled, setScheduled] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    myOutOfOffice()
      .then((o) => {
        if (cancelled) return;
        // Opening the dialog is a sign you want it on; the saved message comes back.
        setEnabled(true);
        setMessage(o.message);
        setScheduled(o.enabled && !!o.start);
        if (o.enabled && o.start) setStart(toLocalInput(o.start));
        if (o.enabled && o.end) setEnd(toLocalInput(o.end));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // Sensible defaults for a new time period: from now until the same time tomorrow.
  function toggleScheduled(on: boolean) {
    setScheduled(on);
    if (on && !start) {
      const now = new Date();
      now.setSeconds(0, 0);
      setStart(toLocalInput(now.toISOString()));
      setEnd(toLocalInput(new Date(now.getTime() + 24 * 60 * 60_000).toISOString()));
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    const res = await setOutOfOffice({ enabled, message, scheduled, start: fromLocalInput(start), end: fromLocalInput(end) });
    setBusy(false);
    if (res.error) setError(res.error);
    else onClose();
  }

  return (
    <Modal label="Out of office" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Out of office</h2>
          <p className="text-sm text-muted">Teammates see you as out of office, with your message in chats with you and when they @mention you.</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Turn on out of office
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Message</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={MAX_OUT_OF_OFFICE_LENGTH}
            rows={4}
            disabled={!loaded}
            placeholder="I'm out of office until Monday. For anything urgent, contact…"
            className="input resize-none"
          />
          <span className="block text-right text-xs text-muted">{message.length}/{MAX_OUT_OF_OFFICE_LENGTH}</span>
        </label>
        <fieldset disabled={!enabled} className="space-y-2 disabled:opacity-50">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={scheduled} onChange={(e) => toggleScheduled(e.target.checked)} /> Only during a time period
          </label>
          {scheduled && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Start</span>
                <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required className="input" />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">End</span>
                <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required className="input" />
              </label>
            </div>
          )}
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button disabled={busy || !loaded} className="btn-primary">{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}
