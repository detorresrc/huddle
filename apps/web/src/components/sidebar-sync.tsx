"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { userTopic } from "@huddle/shared/events";
import { useRealtime } from "./realtime-provider";

/** Refreshes the sidebar when the server says this user's channel list changed. */
export function SidebarSync({ userId }: { userId: string }) {
  const router = useRouter();
  const { subscribe } = useRealtime();
  useEffect(
    () =>
      subscribe(userTopic(userId), (event) => {
        if (event.type === "channels.changed") router.refresh();
      }),
    [subscribe, userId, router],
  );
  return null;
}
