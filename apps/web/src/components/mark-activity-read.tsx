"use client";

import { useEffect } from "react";
import { markAllActivityRead } from "@/app/notification-actions";
import { useUnread } from "./unread-provider";

/** Clears the activity badge shortly after the feed is opened. */
export function MarkActivityRead({ hasUnread }: { hasUnread: boolean }) {
  const { setActivity } = useUnread();
  useEffect(() => {
    if (!hasUnread) return;
    const id = setTimeout(() => {
      setActivity(0);
      void markAllActivityRead();
    }, 1500);
    return () => clearTimeout(id);
  }, [hasUnread, setActivity]);
  return null;
}
