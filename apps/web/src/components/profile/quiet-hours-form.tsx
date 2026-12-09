"use client";

import { useActionState, useState } from "react";
import { setQuietHours, type QuietState } from "@/app/status-actions";

/** Daily quiet hours: no push notifications between two times, in the browser's time zone. */
export function QuietHoursForm({ start, end, timeZone }: { start: string | null; end: string | null; timeZone: string | null }) {
  const [state, action, pending] = useActionState<QuietState, FormData>(setQuietHours, undefined);
  const [enabled, setEnabled] = useState(start !== null && end !== null);
  // The zone the times are in: what was saved, else this browser's.
  const [zone] = useState(() => timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"));
  return (
    <form action={action} className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="quietEnabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        No push notifications every day between
      </label>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input type="time" name="quietStart" defaultValue={start ?? "22:00"} disabled={!enabled} aria-label="Quiet hours start" className="input w-32" />
        <span>and</span>
        <input type="time" name="quietEnd" defaultValue={end ?? "07:00"} disabled={!enabled} aria-label="Quiet hours end" className="input w-32" />
      </div>
      <input type="hidden" name="timeZone" value={zone} />
      <p className="text-xs text-muted">
        Times are in {zone}. Messages still arrive and show in the app; only push notifications wait. To pause for a while instead, use your status in the sidebar.
      </p>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save"}</button>
        {state?.saved && <span role="status" className="text-sm text-green-700 dark:text-green-400">Saved</span>}
        {state?.error && <span role="alert" className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
