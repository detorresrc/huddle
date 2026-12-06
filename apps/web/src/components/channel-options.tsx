"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { archiveChannel, unarchiveChannel } from "@/app/channel-actions";

/** Archive or unarchive a channel. Shown to the channel creator and team owners/admins. */
export function ChannelOptions({ slug, channelId, archived }: { slug: string; channelId: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();

  function toggle() {
    const question = archived
      ? "Unarchive this channel? People can post in it again."
      : "Archive this channel? It becomes read-only and moves to Archived in the sidebar.";
    if (!window.confirm(question)) return;
    start(async () => {
      const res = await (archived ? unarchiveChannel : archiveChannel)(slug, channelId);
      if (res?.error) setError(res.error);
      else {
        setError(undefined);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={toggle}
        disabled={pending}
        className="rounded-lg border border-black/15 px-3 py-1 text-sm hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10"
      >
        {archived ? "Unarchive" : "Archive"}
      </button>
      {error && <span role="alert" className="max-w-56 text-xs text-red-600">{error}</span>}
    </div>
  );
}
