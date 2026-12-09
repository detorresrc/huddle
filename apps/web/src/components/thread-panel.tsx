"use client";

import { useEffect, useRef } from "react";
import type { MessageDTO } from "@huddle/shared/events";
import { Composer } from "./composer";
import { CloseIcon } from "./icons";
import { MessageItem } from "./message-item";

export function ThreadPanel({
  channelId,
  messages,
  loading,
  typingNames,
  currentUserId,
  onClose,
  onReact,
  onEdit,
  onDelete,
  canModerate,
  readOnly,
  onSend,
  onTyping,
  mentionCandidates,
  highlightId,
  savedIds,
  onToggleSave,
  onTogglePin,
  onForward,
  onRemind,
  draftKey,
}: {
  channelId: string;
  messages: MessageDTO[];
  loading: boolean;
  typingNames: string[];
  currentUserId: string;
  onClose: () => void;
  onReact: (messageId: string, emoji: string) => void;
  onEdit: (messageId: string, body: string) => Promise<string | undefined>;
  onDelete: (message: MessageDTO) => void;
  canModerate: boolean;
  readOnly: boolean;
  onSend: (body: string, fileIds: string[]) => Promise<string | undefined>;
  onTyping: () => void;
  mentionCandidates: { id: string; name: string }[];
  /** Reply to scroll to and highlight once, e.g. a search result. */
  highlightId?: string;
  savedIds: ReadonlySet<string>;
  onToggleSave: (message: MessageDTO) => void;
  onTogglePin?: (message: MessageDTO) => void;
  onForward?: (message: MessageDTO) => void;
  onRemind?: (message: MessageDTO) => void;
  draftKey?: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const highlightShown = useRef(false);
  useEffect(() => {
    const target = !highlightShown.current && highlightId ? listRef.current?.querySelector(`[data-message-id="${CSS.escape(highlightId)}"]`) : null;
    if (target) {
      highlightShown.current = true;
      target.scrollIntoView({ block: "center" });
    } else {
      endRef.current?.scrollIntoView({ block: "end" });
    }
  }, [messages.length, highlightId]);

  return (
    <aside aria-label="Thread" className="fixed inset-0 z-40 flex flex-col bg-background md:static md:z-auto md:w-96 md:shrink-0 md:border-l md:border-black/10 md:dark:border-white/15">
      <header className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h2 className="font-semibold">Thread</h2>
        <button onClick={onClose} aria-label="Close thread" className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"><CloseIcon size={18} /></button>
      </header>
      <ul ref={listRef} className="flex-1 space-y-1 overflow-y-auto p-2">
        {loading && messages.length === 0 && <li className="p-3 text-sm opacity-60">Loading…</li>}
        {messages.map((m) => (
          <MessageItem key={m.id} message={m} currentUserId={currentUserId} onReact={onReact} onEdit={readOnly ? undefined : onEdit} onDelete={readOnly ? undefined : onDelete} canModerate={canModerate} readOnly={readOnly} highlighted={m.id === highlightId} saved={savedIds.has(m.id)} onToggleSave={onToggleSave} onTogglePin={onTogglePin} onForward={onForward} onRemind={onRemind} />
        ))}
        <div ref={endRef} />
      </ul>
      <p className="h-5 px-4 text-xs opacity-60" aria-live="polite">
        {typingNames.length > 0 && `${typingNames.join(", ")} ${typingNames.length > 1 ? "are" : "is"} typing…`}
      </p>
      {!readOnly && <Composer channelId={channelId} placeholder="Reply…" onSend={onSend} onTyping={onTyping} mentionCandidates={mentionCandidates} draftKey={draftKey} />}
    </aside>
  );
}
