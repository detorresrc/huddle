"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { markAllActivityRead } from "@/app/notification-actions";
import { useUnread } from "./unread-provider";

/** Clears the activity badge shortly after the feed is opened, and reloads the feed when new items arrive. */
export function MarkActivityRead({ hasUnread }: { hasUnread: boolean }) {
  const router = useRouter();
  const { activity, setActivity } = useUnread();
  const last = useRef(activity);

  useEffect(() => {
    if (activity > last.current) router.refresh();
    last.current = activity;
  }, [activity, router]);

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
