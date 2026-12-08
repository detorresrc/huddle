"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { presenceTopic, type PersonStatus } from "@huddle/shared/events";
import { Avatar } from "./avatar";
import { useRealtime } from "./realtime-provider";

const Ctx = createContext<ReadonlySet<string>>(new Set());
const StatusCtx = createContext<{ statuses: Record<string, PersonStatus>; now: number }>({ statuses: {}, now: 0 });

/** Tracks who in the team is online, from the realtime gateway, and everyone's status. */
export function PresenceProvider({
  teamId,
  initialStatuses = {},
  children,
}: {
  teamId: string;
  initialStatuses?: Record<string, PersonStatus>;
  children: React.ReactNode;
}) {
  const { subscribe } = useRealtime();
  const [online, setOnline] = useState<ReadonlySet<string>>(() => new Set());
  const [statuses, setStatuses] = useState(initialStatuses);
  // Statuses clear themselves at their expiry; this clock re-checks them every 30 seconds.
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
        } else if (event.type === "presence.snapshot") setOnline(new Set(event.online));
        else if (event.type === "presence.changed") {
          setOnline((prev) => {
            if (prev.has(event.userId) === event.online) return prev;
            const next = new Set(prev);
            if (event.online) next.add(event.userId);
            else next.delete(event.userId);
            return next;
          });
        }
      }),
    [subscribe, teamId],
  );

  const statusValue = useMemo(() => ({ statuses, now }), [statuses, now]);
  return (
    <Ctx.Provider value={online}>
      <StatusCtx.Provider value={statusValue}>{children}</StatusCtx.Provider>
    </Ctx.Provider>
  );
}

/** Someone's status right now, without parts that have expired. Null when nothing is set. */
export function useStatus(userId: string | undefined): PersonStatus | null {
  const { statuses, now } = useContext(StatusCtx);
  const s = userId ? statuses[userId] : undefined;
  if (!s) return null;
  const live = !s.expiresAt || Date.parse(s.expiresAt) > now;
  const dnd = !!s.dndUntil && Date.parse(s.dndUntil) > now;
  const out = { emoji: live ? s.emoji : null, text: live ? s.text : null, expiresAt: live ? s.expiresAt : null, dndUntil: dnd ? s.dndUntil : null };
  return out.emoji || out.text || out.dndUntil ? out : null;
}

/** The status emoji (or a bubble for text-only statuses), plus a moon while notifications are paused. */
export function StatusBadge({ userId, className = "" }: { userId: string; className?: string }) {
  const s = useStatus(userId);
  if (!s) return null;
  const label = [s.emoji, s.text].filter(Boolean).join(" ");
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 ${className}`} data-status={label || undefined}>
      {(s.emoji || s.text) && (
        <span role="img" aria-label={`Status: ${label}`} title={label} className="text-[0.95em] leading-none">
          {s.emoji ?? "💬"}
        </span>
      )}
      {s.dndUntil && (
        <span role="img" aria-label="Notifications paused" title="Notifications paused" className="text-[0.85em] leading-none opacity-70">
          🌙
        </span>
      )}
    </span>
  );
}

export function useIsOnline(userId: string | undefined) {
  const online = useContext(Ctx);
  return !!userId && online.has(userId);
}

/** A green dot when the person is online. Place inside a `relative` box. */
export function PresenceDot({ userId, className = "" }: { userId: string; className?: string }) {
  const isOnline = useIsOnline(userId);
  if (!isOnline) return null;
  return (
    <span
      role="img"
      aria-label="Online"
      title="Online"
      data-presence="online"
      className={`block h-2.5 w-2.5 shrink-0 rounded-full bg-green-500 ring-2 ring-background ${className}`}
    />
  );
}

/** An avatar with an online dot at its bottom-right corner. */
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

/** Always shown: green when online, a grey ring when offline. For lists of people. */
export function StatusDot({ userId }: { userId: string }) {
  const isOnline = useIsOnline(userId);
  return (
    <span
      role="img"
      aria-label={isOnline ? "Online" : "Offline"}
      title={isOnline ? "Online" : "Offline"}
      data-presence={isOnline ? "online" : "offline"}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${isOnline ? "bg-green-500" : "border border-current opacity-40"}`}
    />
  );
}
