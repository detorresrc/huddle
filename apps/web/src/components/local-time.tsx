"use client";

/** Formats a timestamp in the viewer's own time zone. */
export function LocalTime({
  iso,
  options = { dateStyle: "medium", timeStyle: "short" },
}: {
  iso: string;
  options?: Intl.DateTimeFormatOptions;
}) {
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {new Date(iso).toLocaleString([], options)}
    </time>
  );
}

export function LocalTimeRange({ startIso, endIso }: { startIso: string; endIso: string }) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameDay = start.toDateString() === end.toDateString();
  return (
    <span suppressHydrationWarning>
      {start.toLocaleString([], { dateStyle: "full", timeStyle: "short" })} –{" "}
      {sameDay
        ? end.toLocaleTimeString([], { timeStyle: "short" })
        : end.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
    </span>
  );
}
