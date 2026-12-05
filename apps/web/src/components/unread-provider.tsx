"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { userTopic } from "@huddle/shared/events";
import { markChannelRead } from "@/app/notification-actions";
import { useRealtime } from "./realtime-provider";

interface UnreadApi {
  counts: Record<string, number>;
  mentions: Record<string, boolean>;
  activity: number;
  setActivity: (n: number) => void;
}

const Ctx = createContext<UnreadApi | null>(null);

export function useUnread() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useUnread must be used inside UnreadProvider");
  return ctx;
}

const CHANNEL_PATH = /\/c\/([0-9a-f-]{36})/;

export function UnreadProvider({
  userId,
  initialCounts,
  initialActivity,
  children,
}: {
  userId: string;
  initialCounts: Record<string, number>;
  initialActivity: number;
  children: React.ReactNode;
}) {
  const { subscribe } = useRealtime();
  const pathname = usePathname();
  const activeChannel = CHANNEL_PATH.exec(pathname)?.[1] ?? null;

  const [counts, setCounts] = useState(initialCounts);
  const [mentions, setMentions] = useState<Record<string, boolean>>({});
  const [activity, setActivity] = useState(initialActivity);

  // The server re-sends counts after router.refresh(); adopt them when they change.
  const serverKey = JSON.stringify(initialCounts);
  const [seenKey, setSeenKey] = useState(serverKey);
  if (seenKey !== serverKey) {
    setSeenKey(serverKey);
    setCounts(initialCounts);
  }
  const [seenActivity, setSeenActivity] = useState(initialActivity);
  if (seenActivity !== initialActivity) {
    setSeenActivity(initialActivity);
    setActivity(initialActivity);
  }

  const activeRef = useRef(activeChannel);
  useEffect(() => {
    activeRef.current = activeChannel;
  }, [activeChannel]);

  const readTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const markRead = useCallback((channelId: string) => {
    setCounts((c) => (c[channelId] ? { ...c, [channelId]: 0 } : c));
    setMentions((m) => (m[channelId] ? { ...m, [channelId]: false } : m));
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => void markChannelRead(channelId), 400);
  }, []);

  const isViewing = (channelId: string) =>
    activeRef.current === channelId && document.visibilityState === "visible" && document.hasFocus();

  // Opening a channel, or returning to the tab, marks it read.
  useEffect(() => {
    // Deferred so the state updates in markRead happen outside the effect body.
    const opened = setTimeout(() => {
      if (activeChannel && isViewing(activeChannel)) markRead(activeChannel);
    }, 0);
    const onFocus = () => {
      if (activeRef.current && isViewing(activeRef.current)) markRead(activeRef.current);
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearTimeout(opened);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [activeChannel, markRead]);

  useEffect(
    () =>
      subscribe(userTopic(userId), (event) => {
        if (event.type === "message.notify") {
          if (isViewing(event.channelId)) {
            markRead(event.channelId);
          } else {
            setCounts((c) => ({ ...c, [event.channelId]: (c[event.channelId] ?? 0) + 1 }));
            if (event.mention) setMentions((m) => ({ ...m, [event.channelId]: true }));
          }
        } else if (event.type === "notification.created") {
          setActivity(event.unread);
        }
      }),
    [subscribe, userId, markRead],
  );

  const value = useMemo(() => ({ counts, mentions, activity, setActivity }), [counts, mentions, activity]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
