"use client";

import { useState } from "react";
import { INLINE_IMAGE_TYPES, REACTION_EMOJIS, type MessageDTO } from "@huddle/shared/events";
import { formatSize } from "@/lib/upload";
import { FileIcon, ReplyIcon, SmileIcon } from "./icons";

// Only http(s) links and in-app meeting links become clickable.
const LINK_RE = /(https?:\/\/[^\s<]+|\/m\/[0-9a-f-]{36})/g;

function renderBody(body: string) {
  return body.split(LINK_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} className="text-blue-600 underline" target={part.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function MessageItem({
  message,
  currentUserId,
  onReact,
  onOpenThread,
}: {
  message: MessageDTO;
  currentUserId: string;
  onReact: (messageId: string, emoji: string) => void;
  onOpenThread?: (message: MessageDTO) => void;
}) {
  const [picker, setPicker] = useState(false);
  const chips = Object.entries(message.reactions).filter(([, users]) => users.length > 0);

  return (
    <li className="group relative rounded-lg px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5" data-message-id={message.id}>
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{message.authorName}</span>
        <time className="text-xs opacity-50" dateTime={message.createdAt} suppressHydrationWarning>{formatTime(message.createdAt)}</time>
      </div>
      {message.body && <p className="whitespace-pre-wrap break-words text-sm">{renderBody(message.body)}</p>}
      {message.files.length > 0 && (
        <ul aria-label="Files" className="mt-1 flex flex-wrap gap-2">
          {message.files.map((f) =>
            (INLINE_IMAGE_TYPES as readonly string[]).includes(f.mimeType) ? (
              <li key={f.id}>
                <a href={`/api/files/${f.id}`} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${f.id}`} alt={f.name} loading="lazy" className="max-h-60 max-w-xs rounded-lg border border-black/10 dark:border-white/20" />
                </a>
              </li>
            ) : (
              <li key={f.id}>
                <a
                  href={`/api/files/${f.id}?download=1`}
                  className="flex items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
                >
                  <FileIcon size={18} className="inline-block shrink-0 opacity-70" />
                  <span className="max-w-48 truncate">{f.name}</span>
                  <span className="text-xs opacity-60">{formatSize(f.size)}</span>
                </a>
              </li>
            ),
          )}
        </ul>
      )}

      {(chips.length > 0 || message.replyCount > 0) && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {chips.map(([emoji, users]) => {
            const mine = users.includes(currentUserId);
            return (
              <button
                key={emoji}
                onClick={() => onReact(message.id, emoji)}
                aria-pressed={mine}
                aria-label={`${emoji} ${users.length}`}
                className={`rounded-full border px-2 py-0.5 text-xs ${mine ? "border-blue-500 bg-blue-500/10" : "border-black/15 dark:border-white/20"}`}
              >
                {emoji} {users.length}
              </button>
            );
          })}
          {onOpenThread && message.replyCount > 0 && (
            <button onClick={() => onOpenThread(message)} className="text-xs text-blue-600 hover:underline">
              {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"}
            </button>
          )}
        </div>
      )}

      <div className="absolute -top-3 right-3 hidden gap-1 rounded-md border border-black/10 bg-background px-1 py-0.5 text-sm shadow-sm group-hover:flex group-focus-within:flex dark:border-white/20">
        <button aria-label="Add reaction" onClick={() => setPicker((p) => !p)} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"><SmileIcon /></button>
        {onOpenThread && (
          <button aria-label="Reply in thread" onClick={() => onOpenThread(message)} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"><ReplyIcon /></button>
        )}
      </div>

      {picker && (
        <div className="absolute right-3 top-5 z-10 flex gap-1 rounded-md border border-black/10 bg-background p-1 shadow dark:border-white/20">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              aria-label={`React ${emoji}`}
              className="rounded px-1 hover:bg-black/10 dark:hover:bg-white/10"
              onClick={() => {
                setPicker(false);
                onReact(message.id, emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
