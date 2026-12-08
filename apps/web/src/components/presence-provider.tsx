"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { presenceTopic } from "@huddle/shared/events";
import { Avatar } from "./avatar";
import { useRealtime } from "./realtime-provider";

const Ctx = createContext<ReadonlySet<string>>(new Set());

/** Tracks who in the team is online, from the realtime gateway. */
export function PresenceProvider({ teamId, children }: { teamId: string; children: React.ReactNode }) {
  const { subscribe } = useRealtime();
  const [online, setOnline] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(
    () =>
      subscribe(presenceTopic(teamId), (event) => {
        if (event.type === "presence.snapshot") setOnline(new Set(event.online));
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

  return <Ctx.Provider value={online}>{children}</Ctx.Provider>;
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
