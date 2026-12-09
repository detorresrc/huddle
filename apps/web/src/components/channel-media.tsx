"use client";

import Link from "next/link";
import { useState } from "react";
import { formatSize } from "@/lib/upload";
import { FileIcon } from "./icons";
import { PhotoViewer } from "./photo-viewer";
import { VoicePlayer } from "./voice-player";

type Item = {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  createdAt: string;
  messageId: string | null;
  authorName: string;
};

const when = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

/** The Photos & files tab: a photo grid with the full-screen viewer, or a list of files and audio. */
export function ChannelMedia({ tab, items, chatHref, moreHref }: { tab: "photos" | "files"; items: Item[]; chatHref: string; moreHref: string | null }) {
  const [viewing, setViewing] = useState<number | null>(null);

  if (items.length === 0) {
    return (
      <p className="p-8 text-center text-sm text-muted">
        {tab === "photos" ? "No photos shared here yet." : "No files or voice messages shared here yet."}
      </p>
    );
  }

  const more = moreHref && (
    <div className="pt-4 text-center">
      <Link href={moreHref} className="btn-secondary">Show older</Link>
    </div>
  );

  if (tab === "photos") {
    return (
      <>
        <ul aria-label="Photos" className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-1.5 lg:grid-cols-6">
          {items.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setViewing(i)}
                aria-label={`Open photo ${p.name}, from ${p.authorName}`}
                className="block aspect-square w-full overflow-hidden rounded-lg bg-black/5 focus-visible:outline-2 focus-visible:outline-brand-500 dark:bg-white/5"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/files/${p.id}?variant=thumb`} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform hover:scale-105" />
              </button>
            </li>
          ))}
        </ul>
        {more}
        {viewing !== null && (
          <PhotoViewer
            photos={items.map((p) => ({ ...p, caption: `From ${p.authorName} · ${when(p.createdAt)}` }))}
            start={viewing}
            onClose={() => setViewing(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <ul aria-label="Files and audio" className="divide-y divide-line rounded-xl border border-line">
        {items.map((f) => {
          const audio = f.mimeType.startsWith("audio/");
          return (
            <li key={f.id} className="flex flex-wrap items-center gap-3 p-3">
              {audio ? (
                <VoicePlayer id={f.id} name={f.name} durationMs={f.durationMs} voice={!!f.durationMs} />
              ) : (
                <a href={`/api/files/${f.id}?download=1`} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface text-muted">
                    <FileIcon size={20} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{f.name}</span>
                    <span className="block text-xs text-muted">{formatSize(f.size)}</span>
                  </span>
                </a>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-muted">
                <span>
                  {f.authorName} · {when(f.createdAt)}
                </span>
                {f.messageId && (
                  <Link href={`${chatHref}?m=${f.messageId}`} className="text-link">
                    Show in chat
                  </Link>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {more}
    </>
  );
}
