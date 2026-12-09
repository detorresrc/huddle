"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { presenceTopic, type PersonStatus } from "@huddle/shared/events";
import { chosenAvailability, outOfOfficeActive, presenceState, PRESENCE_LABELS, type PresenceState } from "@huddle/shared/presence";
import { Avatar } from "./avatar";
import { useRealtime } from "./realtime-provider";

type Live = { online: ReadonlySet<string>; idle: ReadonlySet<string> };
const Ctx = createContext<Live>({ online: new Set(), idle: new Set() });
const StatusCtx = createContext<{ statuses: Record<string, PersonStatus>; now: number }>({ statuses: {}, now: 0 });

const DEFAULT_AWAY_AFTER_MS = 5 * 60_000;
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"] as const;

/**
 * Tracks who in the team is online and idle (from the realtime gateway) and everyone's status.
 * Also reports this tab as idle after `awayAfterMs` without activity, so others see "Away".
 */
export function PresenceProvider({
  teamId,
  initialStatuses = {},
  awayAfterMs = DEFAULT_AWAY_AFTER_MS,
  children,
}: {
  teamId: string;
  initialStatuses?: Record<string, PersonStatus>;
  awayAfterMs?: number;
  children: React.ReactNode;
}) {
  const { subscribe, send, connectionId } = useRealtime();
  const [live, setLive] = useState<Live>(() => ({ online: new Set(), idle: new Set() }));
  const [statuses, setStatuses] = useState(initialStatuses);
  // Statuses and availabilities reset at their time, and out of office starts at its time;
  // this clock re-checks them every 30 seconds.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(
    () =>
      subscribe(presenceTopic(teamId), (event) => {
        if (event.type === "status.changed") {
          setStatuses((prev) => ({ ...prev, [event.userId]: event.status }));
          setNow(Date.now());
        } else if (event.type === "presence.snapshot") {
          setLive({ online: new Set(event.online), idle: new Set(event.idle) });
        } else if (event.type === "presence.changed") {
          setLive((prev) => {
            const isIdle = event.online && !!event.idle;
            if (prev.online.has(event.userId) === event.online && prev.idle.has(event.userId) === isIdle) return prev;
            const online = new Set(prev.online);
            const idle = new Set(prev.idle);
            if (event.online) online.add(event.userId);
            else online.delete(event.userId);
            if (isIdle) idle.add(event.userId);
            else idle.delete(event.userId);
            return { online, idle };
          });
        }
      }),
    [subscribe, teamId],
  );

  // Idle detection: no pointer, keyboard or focus activity in this tab for `awayAfterMs`.
  const idleRef = useRef(false);
  useEffect(() => {
    let last = Date.now();
    const report = (idle: boolean) => {
      if (idle === idleRef.current) return;
      idleRef.current = idle;
      send({ type: "idle", idle });
    };
    const active = () => {
      last = Date.now();
      if (idleRef.current) report(false);
    };
    const onVisible = () => document.visibilityState === "visible" && active();
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, active, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      if (Date.now() - last >= awayAfterMs) report(true);
    }, Math.min(15_000, Math.max(500, awayAfterMs / 4)));
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, active);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [send, awayAfterMs]);
  // A new connection starts out active; tell it if this tab is still idle.
  useEffect(() => {
    if (connectionId > 0 && idleRef.current) send({ type: "idle", idle: true });
  }, [connectionId, send]);

  const statusValue = useMemo(() => ({ statuses, now }), [statuses, now]);
  return (
    <Ctx.Provider value={live}>
      <StatusCtx.Provider value={statusValue}>{children}</StatusCtx.Provider>
    </Ctx.Provider>
  );
}

/** Drops the parts of a status that have expired or ended. Null when nothing is left. */
function current(s: PersonStatus | undefined, now: number): PersonStatus | null {
  if (!s) return null;
  const live = !s.expiresAt || Date.parse(s.expiresAt) > now;
  const availability = chosenAvailability(s, now);
  const ooo = s.outOfOffice && (!s.outOfOffice.end || Date.parse(s.outOfOffice.end) > now) ? s.outOfOffice : null;
  const out: PersonStatus = {
    emoji: live ? s.emoji : null,
    text: live ? s.text : null,
    expiresAt: live ? s.expiresAt : null,
    showWhenMessaged: s.showWhenMessaged,
    availability,
    availabilityUntil: availability ? s.availabilityUntil : null,
    outOfOffice: ooo,
  };
  return out.emoji || out.text || out.availability || out.outOfOffice ? out : null;
}

/** Someone's status right now, without parts that have expired. Null when nothing is set. */
export function useStatus(userId: string | undefined): PersonStatus | null {
  const { statuses, now } = useContext(StatusCtx);
  return userId ? current(statuses[userId], now) : null;
}

/** Looks up anyone's current status, e.g. for a list of people. */
export function useStatusLookup() {
  const { statuses, now } = useContext(StatusCtx);
  return useCallback((userId: string) => ({ status: current(statuses[userId], now), now }), [statuses, now]);
}

/** What others see for someone: Available, Away, Busy, Do not disturb, Be right back, Offline or Out of office. */
export function usePresence(userId: string | undefined): { state: PresenceState; label: string } {
  const { online, idle } = useContext(Ctx);
  const { statuses, now } = useContext(StatusCtx);
  const state = userId
    ? presenceState({ connected: online.has(userId), idle: idle.has(userId), status: statuses[userId] }, now)
    : "offline";
  return { state, label: PRESENCE_LABELS[state] };
}

export function useIsOnline(userId: string | undefined) {
  return useContext(Ctx).online.has(userId ?? "");
}

/** True while the person's out of office is on (and inside its time period). */
export function useOutOfOffice(userId: string | undefined) {
  const { statuses, now } = useContext(StatusCtx);
  const s = userId ? statuses[userId] : undefined;
  return outOfOfficeActive(s, now) ? s!.outOfOffice! : null;
}

/** The status emoji (or a bubble for text-only statuses), with the text as its label. */
export function StatusBadge({ userId, className = "" }: { userId: string; className?: string }) {
  const s = useStatus(userId);
  if (!s || (!s.emoji && !s.text)) return null;
  const label = [s.emoji, s.text].filter(Boolean).join(" ");
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 ${className}`} data-status={label}>
      <span role="img" aria-label={`Status: ${label}`} title={label} className="text-[0.95em] leading-none">
        {s.emoji ?? "💬"}
      </span>
    </span>
  );
}

const ICON_COLORS: Record<PresenceState, string> = {
  available: "text-green-600",
  away: "text-amber-500",
  brb: "text-amber-500",
  busy: "text-red-600",
  dnd: "text-red-600",
  offline: "text-gray-400 dark:text-gray-500",
  ooo: "text-fuchsia-700 dark:text-fuchsia-400",
};

/**
 * Teams-style presence icon: a coloured circle with a symbol, so it reads without colour too
 * (check, clock, bar, arrow; offline is a hollow ring with a cross).
 */
export function PresenceIcon({ state, size = 10, className = "" }: { state: PresenceState; size?: number; className?: string }) {
  const mark = "white";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" className={`shrink-0 ${ICON_COLORS[state]} ${className}`}>
      {state === "offline" ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="8" fill="currentColor" />
          {state === "available" && <path d="M4.6 8.2l2.2 2.2 4.6-4.8" fill="none" stroke={mark} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
          {(state === "away" || state === "brb") && <path d="M8 4.2V8.4l2.6 1.6" fill="none" stroke={mark} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
          {state === "dnd" && <path d="M4.5 8h7" stroke={mark} strokeWidth="2" strokeLinecap="round" />}
          {state === "ooo" && <path d="M11.5 8H5M7.6 5.2L4.8 8l2.8 2.8" fill="none" stroke={mark} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
        </>
      )}
    </svg>
  );
}

/** The presence icon on an avatar's corner. Hidden while offline. Place inside a `relative` box. */
export function PresenceDot({ userId, className = "" }: { userId: string; className?: string }) {
  const { state, label } = usePresence(userId);
  if (state === "offline") return null;
  return (
    <span role="img" aria-label={label} title={label} data-presence={state} className={`block rounded-full bg-background p-px ${className}`}>
      <PresenceIcon state={state} size={10} className="block" />
    </span>
  );
}

/** An avatar with the presence icon at its bottom-right corner. */
export function AvatarWithPresence({
  userId,
  name,
  image,
  size = 32,
}: {
  userId: string;
  name: string;
  image?: string | null;
  size?: number;
}) {
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar name={name} image={image} size={size} />
      <PresenceDot userId={userId} className="absolute -bottom-0.5 -right-0.5" />
    </span>
  );
}

/** Always shown, offline included. For lists of people. */
export function StatusDot({ userId }: { userId: string }) {
  const { state, label } = usePresence(userId);
  return (
    <span role="img" aria-label={label} title={label} data-presence={state} className="inline-flex shrink-0">
      <PresenceIcon state={state} size={10} />
    </span>
  );
}
