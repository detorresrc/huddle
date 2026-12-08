"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { archiveChannel, unarchiveChannel, updateChannel } from "@/app/channel-actions";
import { MAX_TOPIC_LENGTH } from "@/lib/channel-name";
import { SettingsIcon } from "./icons";

/**
 * Channel settings: rename, set the topic, archive or unarchive.
 * Shown to the channel creator and team owners/admins.
 */
export function ChannelOptions({
  slug,
  channelId,
  name,
  topic,
  archived,
}: {
  slug: string;
  channelId: string;
  name: string;
  topic: string | null;
  archived: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [archiveError, setArchiveError] = useState<string>();
  const rootRef = useRef<HTMLDivElement>(null);

  const [saveState, save, saving] = useActionState(async (prev: Awaited<ReturnType<typeof updateChannel>>, formData: FormData) => {
    const res = await updateChannel(slug, channelId, prev, formData);
    if (!res?.error) {
      setOpen(false);
      router.refresh();
    }
    return res;
  }, undefined);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  function toggleArchive() {
    const question = archived
      ? "Unarchive this channel? People can post in it again."
      : "Archive this channel? It becomes read-only and moves to Archived in the sidebar.";
    if (!window.confirm(question)) return;
    start(async () => {
      const res = await (archived ? unarchiveChannel : archiveChannel)(slug, channelId);
      if (res?.error) setArchiveError(res.error);
      else {
        setArchiveError(undefined);
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Channel settings"
        title="Channel settings"
        className="flex items-center rounded-lg border border-black/15 px-2 py-1 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
      >
        <SettingsIcon />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Channel settings"
          className="absolute right-0 top-9 z-20 w-80 max-w-[calc(100vw-1.5rem)] space-y-3 rounded-lg border border-black/10 bg-background p-3 text-sm shadow-lg dark:border-white/20"
        >
          {archived ? (
            <p className="text-xs opacity-70">This channel is archived. Unarchive it to rename it or change the topic.</p>
          ) : (
            <form action={save} className="space-y-2">
              <label className="block space-y-1">
                <span className="font-medium">Name</span>
                <input name="name" defaultValue={name} required maxLength={40} autoComplete="off" className="input" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Topic</span>
                <input
                  name="topic"
                  defaultValue={topic ?? ""}
                  maxLength={MAX_TOPIC_LENGTH}
                  placeholder="What this channel is about"
                  autoComplete="off"
                  className="input"
                />
              </label>
              {saveState?.error && <p role="alert" className="text-xs text-red-600">{saveState.error}</p>}
              <button disabled={saving} className="btn-primary w-full">{saving ? "Saving…" : "Save"}</button>
            </form>
          )}
          <div className="border-t border-black/10 pt-3 dark:border-white/15">
            <button
              onClick={toggleArchive}
              disabled={pending}
              className="w-full rounded-lg border border-black/15 px-3 py-1.5 hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10"
            >
              {archived ? "Unarchive channel" : "Archive channel"}
            </button>
            {archiveError && <p role="alert" className="mt-1 text-xs text-red-600">{archiveError}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
