"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CalendarItem } from "@/lib/calendar";
import { RepeatIcon } from "./icons";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function CalendarView({ slug, items }: { slug: string; items: CalendarItem[] }) {
  // Hydrate with a fixed "now" from the first client render so server and client agree.
  const [today] = useState(() => new Date());
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  // Small screens show dots in the grid; tapping a day lists its meetings below.
  const [selected, setSelected] = useState(today);

  const days = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const gridStart = new Date(first);
    gridStart.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return d;
    });
  }, [cursor]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) {
      const key = new Date(item.startsAt).toDateString();
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [items]);

  const selectedEvents = byDay.get(selected.toDateString()) ?? [];
  const upcoming = items.filter((i) => new Date(i.endsAt) >= today).slice(0, 8);
  const monthLabel = cursor.toLocaleString([], { month: "long", year: "numeric" });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button aria-label="Previous month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} className="rounded border border-black/15 px-2 py-1 dark:border-white/20">‹</button>
          <h2 className="w-36 text-center font-medium sm:w-44" aria-live="polite">{monthLabel}</h2>
          <button aria-label="Next month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} className="rounded border border-black/15 px-2 py-1 dark:border-white/20">›</button>
          <button onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))} className="ml-1 text-sm underline opacity-70 sm:ml-2">Today</button>
        </div>
        <Link href={`/t/${slug}/calendar/new`} className="btn-primary">New meeting</Link>
      </div>

      <div role="grid" aria-label={monthLabel} className="grid shrink-0 grid-cols-7 overflow-hidden rounded-lg border border-black/10 text-sm dark:border-white/20">
        {WEEKDAYS.map((d) => (
          <div key={d} role="columnheader" className="border-b border-black/10 bg-black/5 py-1 text-center text-xs font-medium sm:px-2 sm:text-left dark:border-white/20 dark:bg-white/5">{d}</div>
        ))}
        {days.map((d) => {
          const inMonth = d.getMonth() === cursor.getMonth();
          const events = byDay.get(d.toDateString()) ?? [];
          return (
            <div
              key={d.toISOString()}
              role="gridcell"
              className={`min-w-0 border-b border-r border-black/10 sm:min-h-24 sm:p-1 dark:border-white/20 ${inMonth ? "" : "opacity-40"}`}
            >
              <button
                type="button"
                onClick={() => setSelected(d)}
                aria-label={`${d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}${events.length ? `, ${events.length} meeting${events.length === 1 ? "" : "s"}` : ""}`}
                aria-pressed={sameDay(d, selected)}
                className={`flex h-12 w-full flex-col items-center gap-1 pt-1 sm:hidden ${sameDay(d, selected) ? "bg-blue-500/10" : ""}`}
              >
                <span suppressHydrationWarning className={`rounded-full px-1.5 text-xs ${sameDay(d, today) ? "bg-blue-600 text-white" : ""}`}>{d.getDate()}</span>
                {events.length > 0 && (
                  <span className="flex gap-0.5" aria-hidden="true">
                    {events.slice(0, 3).map((e) => <span key={e.key} className="h-1.5 w-1.5 rounded-full bg-blue-600" />)}
                  </span>
                )}
              </button>
              <div className={`mb-1 hidden rounded-full px-1.5 text-xs sm:inline-block ${sameDay(d, today) ? "bg-blue-600 text-white" : ""}`}>{d.getDate()}</div>
              <ul className="hidden space-y-0.5 sm:block">
                {events.map((e) => (
                  <li key={e.key}>
                    <Link
                      href={`/t/${slug}/calendar/${e.id}?at=${encodeURIComponent(e.startsAt)}`}
                      className={`block truncate rounded bg-blue-500/15 px-1 text-xs hover:bg-blue-500/25 ${e.myStatus === "declined" ? "line-through opacity-60" : ""}`}
                      title={e.title}
                    >
                      {e.recurring && <RepeatIcon size={10} aria-label="Repeats" className="mr-0.5 inline-block align-[-1px]" />}
                      <span suppressHydrationWarning>{new Date(e.startsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span> {e.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <section aria-label="Selected day" className="space-y-2 sm:hidden">
        <h2 className="font-medium" suppressHydrationWarning>{selected.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</h2>
        {selectedEvents.length === 0 && <p className="text-sm opacity-60">No meetings this day.</p>}
        <ul className="space-y-1">
          {selectedEvents.map((e) => (
            <li key={e.key}>
              <Link href={`/t/${slug}/calendar/${e.id}?at=${encodeURIComponent(e.startsAt)}`} className={`flex items-center gap-2 rounded-lg bg-blue-500/10 px-3 py-2 text-sm ${e.myStatus === "declined" ? "line-through opacity-60" : ""}`}>
                <span className="shrink-0 opacity-70" suppressHydrationWarning>{new Date(e.startsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                <span className="min-w-0 truncate font-medium">{e.title}</span>
                {e.recurring && <RepeatIcon size={12} aria-label="Repeats" className="ml-auto inline-block shrink-0 opacity-60" />}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Upcoming meetings" className="space-y-2">
        <h2 className="font-medium">Upcoming</h2>
        {upcoming.length === 0 && <p className="text-sm opacity-60">No upcoming meetings.</p>}
        <ul className="space-y-1">
          {upcoming.map((e) => (
            <li key={e.key}>
              <Link href={`/t/${slug}/calendar/${e.id}?at=${encodeURIComponent(e.startsAt)}`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-black/5 sm:px-3 dark:hover:bg-white/10">
                <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                  {e.recurring && <RepeatIcon size={14} aria-label="Repeats" className="inline-block shrink-0 opacity-60" />}
                  <span className="truncate">{e.title}</span>
                </span>
                <span className="shrink-0 text-sm opacity-70" suppressHydrationWarning>
                  {new Date(e.startsAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
