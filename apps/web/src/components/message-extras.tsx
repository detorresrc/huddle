"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { LinkPreviewDTO, MessageDTO } from "@huddle/shared/events";
import { closePoll, votePoll } from "@/app/extra-actions";
import { PollIcon } from "./icons";

/** The quoted message above a reply. Tapping it jumps to the original. */
export function QuoteBlock({ quote }: { quote: NonNullable<MessageDTO["quote"]> }) {
  const pathname = usePathname();
  const body = (
    <>
      <span className="block text-xs font-semibold text-brand-700 dark:text-brand-500">{quote.deleted ? "Original message" : quote.authorName}</span>
      <span className={`line-clamp-2 text-sm ${quote.deleted ? "italic text-muted" : "text-foreground/80"}`}>
        {quote.deleted ? "This message was deleted." : quote.preview || "Attachment"}
      </span>
    </>
  );
  const cls = "mb-1 block max-w-lg rounded-lg border-l-4 border-brand-500 bg-brand-50/70 px-3 py-1.5 dark:bg-brand-500/10";
  return quote.deleted ? (
    <div data-quote className={cls}>{body}</div>
  ) : (
    <Link data-quote href={`${pathname.split("/files")[0]}?m=${quote.id}`} className={`${cls} hover:bg-brand-50 dark:hover:bg-brand-500/15`}>
      {body}
    </Link>
  );
}

/** Title, description and image for the first link in a message. */
export function LinkPreviewCard({ preview }: { preview: LinkPreviewDTO }) {
  const [imageOk, setImageOk] = useState(true);
  // The image may fail before React is attached to it (server-rendered pages), so check once on mount too.
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth === 0) setImageOk(false);
  }, []);
  return (
    <a
      data-link-preview
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="mt-1.5 flex max-w-lg overflow-hidden rounded-xl border border-line bg-background hover:bg-surface"
    >
      <span className="w-1 shrink-0 bg-brand-500" aria-hidden="true" />
      <span className="min-w-0 flex-1 p-3">
        {preview.siteName && <span className="block truncate text-xs text-muted">{preview.siteName}</span>}
        <span className="line-clamp-2 block text-sm font-semibold text-brand-700 dark:text-brand-500">{preview.title}</span>
        {preview.description && <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{preview.description}</span>}
      </span>
      {preview.imageUrl && imageOk && (
        // The image comes from the linked site; no cookies or referrer are sent with it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={preview.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageOk(false)}
          className="h-24 w-24 shrink-0 self-center object-cover sm:h-28 sm:w-28"
        />
      )}
    </a>
  );
}

/** A poll: tap an option to vote (again to take it back); results show live. */
export function PollCard({
  message,
  currentUserId,
  canClose,
  readOnly,
  names,
}: {
  message: MessageDTO;
  currentUserId: string;
  canClose: boolean;
  readOnly: boolean;
  /** Display names by user id, for "who voted". */
  names?: Record<string, string>;
}) {
  const poll = message.poll!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const voters = new Set(poll.options.flatMap((o) => o.voters));
  const total = poll.options.reduce((n, o) => n + o.voters.length, 0);
  const top = Math.max(0, ...poll.options.map((o) => o.voters.length));
  const voted = poll.options.some((o) => o.voters.includes(currentUserId));
  const disabled = busy || poll.closed || readOnly;

  async function run(work: () => Promise<{ error?: string }>) {
    setBusy(true);
    setError(undefined);
    const res = await work();
    setBusy(false);
    if (res.error) setError(res.error);
  }

  return (
    <div data-poll role="group" aria-label={`Poll: ${message.body}`} className="mt-1 w-full max-w-md rounded-xl border border-line bg-background p-3">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
        <PollIcon size={14} /> Poll{poll.multiple ? " · choose any" : ""}
        {poll.closed && <span className="rounded bg-surface px-1.5 py-0.5 normal-case tracking-normal">Closed</span>}
      </p>
      <p className="mt-1 font-semibold">{message.body}</p>
      <ul className="mt-2 space-y-1.5">
        {poll.options.map((o) => {
          const mine = o.voters.includes(currentUserId);
          const share = total ? o.voters.length / total : 0;
          const showResults = voted || poll.closed || readOnly;
          return (
            <li key={o.id}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={mine}
                onClick={() => run(() => votePoll(message.channelId, message.id, o.id))}
                title={o.voters.length && names ? o.voters.map((id) => names[id] ?? "Someone").join(", ") : undefined}
                className={`relative flex w-full items-center gap-2 overflow-hidden rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:cursor-default ${mine ? "border-brand-500" : "border-line hover:border-brand-500/50"}`}
              >
                {showResults && (
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 ${o.voters.length === top && top > 0 ? "bg-brand-500/20" : "bg-black/5 dark:bg-white/10"}`}
                    style={{ width: `${share * 100}%` }}
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative flex h-4 w-4 shrink-0 items-center justify-center border ${poll.multiple ? "rounded" : "rounded-full"} ${mine ? "border-brand-600 bg-brand-600 text-white" : "border-black/30 dark:border-white/30"}`}
                >
                  {mine && "✓"}
                </span>
                <span className="relative min-w-0 flex-1 break-words">{o.text}</span>
                {showResults && (
                  <span className="relative shrink-0 text-xs tabular-nums text-muted">
                    {o.voters.length} · {Math.round(share * 100)}%
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span>
          {voters.size} {voters.size === 1 ? "person" : "people"} voted
          {!voted && !poll.closed && !readOnly ? " · vote to see results" : ""}
        </span>
        {canClose && !poll.closed && !readOnly && (
          <button
            type="button"
            disabled={busy}
            onClick={() => window.confirm("Close this poll? Nobody can vote after that.") && run(() => closePoll(message.channelId, message.id))}
            className="text-link"
          >
            Close poll
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
