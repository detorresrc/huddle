"use client";

import { useRef, useState } from "react";
import { INLINE_IMAGE_TYPES, MAX_MESSAGE_LENGTH, REACTION_EMOJIS, type MessageDTO } from "@huddle/shared/events";
import { formatSize } from "@/lib/upload";
import { EditedLabel } from "./edit-history";
import { EmojiPicker } from "./emoji-picker";
import { FormattedBody } from "./formatted-body";
import { AvatarWithPresence, StatusBadge } from "./presence-provider";
import { BookmarkIcon, FileIcon, PencilIcon, PinIcon, ReplyIcon, SmileIcon, TrashIcon } from "./icons";

function formatTime(iso: string) {
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function MessageItem({
  message,
  currentUserId,
  onReact,
  onOpenThread,
  onEdit,
  onDelete,
  canModerate = false,
  readOnly = false,
  highlighted = false,
  saved = false,
  onTogglePin,
  onToggleSave,
}: {
  message: MessageDTO;
  currentUserId: string;
  onReact: (messageId: string, emoji: string) => void;
  onOpenThread?: (message: MessageDTO) => void;
  /** Saves new text; resolves with an error message, or undefined on success. */
  onEdit?: (messageId: string, body: string) => Promise<string | undefined>;
  onDelete?: (message: MessageDTO) => void;
  /** Team owners and admins may delete other people's messages. */
  canModerate?: boolean;
  /** Archived channel: show reactions but allow no changes. */
  readOnly?: boolean;
  /** Marks the message someone jumped to (from search). */
  highlighted?: boolean;
  /** The current user saved this message. */
  saved?: boolean;
  onTogglePin?: (message: MessageDTO) => void;
  onToggleSave?: (message: MessageDTO) => void;
}) {
  const [picker, setPicker] = useState(false);
  // The full emoji picker, opened from "More emoji" and anchored to the reaction button.
  const [fullPicker, setFullPicker] = useState<HTMLElement | null>(null);
  const reactButtonRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [editError, setEditError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const mine = message.authorId === currentUserId;
  const isBuzz = message.kind === "buzz";
  const canEdit = !!onEdit && mine && !message.deleted && !isBuzz;
  const canDelete = !!onDelete && !message.deleted && (mine || canModerate);

  function startEdit() {
    setDraft(message.body);
    setEditError(undefined);
    setEditing(true);
    requestAnimationFrame(() => {
      const el = editRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  async function saveEdit() {
    if (!onEdit || saving) return;
    setSaving(true);
    const err = await onEdit(message.id, draft);
    setSaving(false);
    if (err) setEditError(err);
    else setEditing(false);
  }

  if (message.deleted) {
    return (
      <li className="group relative rounded-lg px-2 py-2 sm:px-3" data-message-id={message.id}>
        <p className="text-sm italic opacity-60">This message was deleted.</p>
        {onOpenThread && message.replyCount > 0 && (
          <button onClick={() => onOpenThread(message)} className="mt-1 text-xs text-blue-600 hover:underline">
            {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"}
          </button>
        )}
      </li>
    );
  }
  const chips = Object.entries(message.reactions).filter(([, users]) => users.length > 0);

  return (
    <li tabIndex={0} data-highlighted={highlighted || undefined} className="group relative flex gap-2 rounded-lg px-2 py-2 outline-none data-[highlighted]:bg-amber-400/20 data-[highlighted]:ring-1 data-[highlighted]:ring-amber-500/50 hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-3 sm:px-3 dark:hover:bg-white/5" data-message-id={message.id}>
      <div className="pt-0.5">
        <AvatarWithPresence userId={message.authorId} name={message.authorName} image={message.authorImage} size={32} />
      </div>
      <div className="min-w-0 flex-1">
      {message.pin && (
        <p className="mb-0.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
          <PinIcon size={12} /> Pinned{message.pin.byName ? ` by ${message.pin.byName}` : ""}
        </p>
      )}
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{message.authorName}</span>
        <StatusBadge userId={message.authorId} className="self-center" />
        <time className="text-xs opacity-50" dateTime={message.createdAt} suppressHydrationWarning>{formatTime(message.createdAt)}</time>
        {message.editedAt && (
          <EditedLabel channelId={message.channelId} messageId={message.id} editedAt={message.editedAt} />
        )}
        {saved && (
          <span className="self-center text-blue-600" title="Saved">
            <BookmarkIcon size={12} filled aria-label="Saved" role="img" aria-hidden={false} />
          </span>
        )}
      </div>
      {editing ? (
        <div className="mt-1 space-y-1">
          <textarea
            ref={editRef}
            value={draft}
            rows={Math.min(8, Math.max(2, draft.split("\n").length))}
            maxLength={MAX_MESSAGE_LENGTH}
            aria-label="Edited message text"
            className="input resize-none"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setEditing(false);
              } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void saveEdit();
              }
            }}
          />
          <div className="flex items-center gap-2 text-xs">
            <button onClick={() => void saveEdit()} disabled={saving} className="btn-primary px-3 py-1 text-xs">
              {saving ? "Saving…" : "Save"}
            </button>
            <button onClick={() => setEditing(false)} className="underline opacity-70">Cancel</button>
            <span className="hidden opacity-50 sm:inline">Enter to save, Esc to cancel</span>
            {editError && <span role="alert" className="text-red-600">{editError}</span>}
          </div>
        </div>
      ) : (
        isBuzz ? (
          <p data-buzz className="mt-0.5 inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-400/10 px-3 py-1 text-sm">
            <span aria-hidden="true">📳</span>
            <span className="font-extrabold tracking-wider text-amber-700 dark:text-amber-400">{message.body}</span>
            <span className="text-muted">{mine ? "You buzzed the conversation" : "buzzed you"}</span>
          </p>
        ) : (
          message.body && <FormattedBody body={message.body} />
        )
      )}
      {message.files.length > 0 && (
        <ul aria-label="Files" className="mt-1 flex flex-wrap gap-2">
          {message.files.map((f) =>
            (INLINE_IMAGE_TYPES as readonly string[]).includes(f.mimeType) ? (
              <li key={f.id} className="min-w-0 max-w-full sm:max-w-xs">
                <a href={`/api/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${f.id}`} alt={f.name} loading="lazy" className="max-h-60 max-w-full rounded-lg border border-black/10 dark:border-white/20" />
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
                disabled={readOnly}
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

      </div>

      {(!readOnly || onToggleSave) && <div className="absolute -top-3 right-3 hidden gap-1 rounded-md border border-black/10 bg-background px-1 py-0.5 text-sm shadow-sm group-hover:flex group-focus-within:flex dark:border-white/20">
        {!readOnly && <button ref={reactButtonRef} aria-label="Add reaction" aria-expanded={picker} onClick={() => setPicker((p) => !p)} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"><SmileIcon /></button>}
        {onOpenThread && !readOnly && (
          <button aria-label="Reply in thread" onClick={() => onOpenThread(message)} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"><ReplyIcon /></button>
        )}
        {onToggleSave && (
          <button
            aria-label={saved ? "Remove from saved" : "Save for later"}
            title={saved ? "Remove from saved" : "Save for later"}
            onClick={() => onToggleSave(message)}
            className={`rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 ${saved ? "text-blue-600" : ""}`}
          >
            <BookmarkIcon filled={saved} />
          </button>
        )}
        {onTogglePin && !readOnly && (
          <button
            aria-label={message.pin ? "Unpin message" : "Pin message"}
            title={message.pin ? "Unpin message" : "Pin to channel"}
            onClick={() => onTogglePin(message)}
            className={`rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 ${message.pin ? "text-amber-600" : ""}`}
          >
            <PinIcon />
          </button>
        )}
        {canEdit && !editing && (
          <button aria-label="Edit message" onClick={startEdit} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"><PencilIcon /></button>
        )}
        {canDelete && (
          <button aria-label="Delete message" onClick={() => onDelete!(message)} className="rounded p-1 text-red-600 hover:bg-red-500/10"><TrashIcon /></button>
        )}
      </div>}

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
          <button
            aria-label="More emoji"
            title="More emoji"
            className="rounded px-1.5 text-sm opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
            onClick={() => {
              setPicker(false);
              setFullPicker(reactButtonRef.current);
            }}
          >
            +
          </button>
        </div>
      )}
      {fullPicker && (
        <EmojiPicker anchor={fullPicker} label="Add a reaction" onPick={(e) => onReact(message.id, e)} onClose={() => setFullPicker(null)} />
      )}
    </li>
  );
}
