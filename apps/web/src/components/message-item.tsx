"use client";

import { useEffect, useRef, useState } from "react";
import { INLINE_AUDIO_TYPES, INLINE_IMAGE_TYPES, MAX_MESSAGE_LENGTH, REACTION_EMOJIS, type FileDTO, type MessageDTO } from "@huddle/shared/events";
import { formatSize } from "@/lib/upload";
import { EditedLabel } from "./edit-history";
import { EmojiPicker } from "./emoji-picker";
import { PhotoViewer } from "./photo-viewer";
import { VoicePlayer } from "./voice-player";
import { LinkPreviewCard, PollCard, QuoteBlock } from "./message-extras";
import { FormattedBody } from "./formatted-body";
import { AvatarWithPresence, StatusBadge } from "./presence-provider";
import { BookmarkIcon, ClockIcon, FileIcon, ForwardIcon, QuoteIcon, PencilIcon, PinIcon, ReplyIcon, SmileIcon, TrashIcon } from "./icons";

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
  onQuote,
  onForward,
  onRemind,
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
  /** Reply in the conversation, quoting this message. */
  onQuote?: (message: MessageDTO) => void;
  onForward?: (message: MessageDTO) => void;
  onRemind?: (message: MessageDTO) => void;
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
  const isPoll = message.kind === "poll" && !!message.poll;
  const canEdit = !!onEdit && mine && !message.deleted && !isBuzz && !isPoll;
  const moreActions = [
    onQuote && !readOnly && !isBuzz && { label: "Quote reply", run: () => onQuote(message) },
    onForward && message.kind === "text" && { label: "Forward", run: () => onForward(message) },
    onRemind && { label: "Remind me", run: () => onRemind(message) },
  ].filter((a): a is { label: string; run: () => void } => !!a);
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
      {message.forwardedFromName && (
        <p className="mb-0.5 flex items-center gap-1 text-xs text-muted">
          <ForwardIcon size={12} /> Forwarded from {message.forwardedFromName}
        </p>
      )}
      {message.quote && <QuoteBlock quote={message.quote} />}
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
        ) : isPoll ? (
          <PollCard message={message} currentUserId={currentUserId} canClose={mine || canModerate} readOnly={readOnly} />
        ) : (
          message.body && <FormattedBody body={message.body} />
        )
      )}
      {message.linkPreview && !editing && <LinkPreviewCard preview={message.linkPreview} />}
      {message.files.length > 0 && <Attachments files={message.files} author={message.authorName} />}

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
        {moreActions.length > 0 && <MoreActions actions={moreActions} />}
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

const isImage = (f: FileDTO) => (INLINE_IMAGE_TYPES as readonly string[]).includes(f.mimeType);
const isAudio = (f: FileDTO) => (INLINE_AUDIO_TYPES as readonly string[]).includes(f.mimeType);

/** A message's files: photos as thumbnails (tap for full screen), audio as a player, the rest as downloads. */
function Attachments({ files, author }: { files: FileDTO[]; author: string }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = files.filter(isImage);
  const single = photos.length === 1;
  return (
    <div className="mt-1 space-y-2">
      {photos.length > 0 && (
        <ul aria-label="Photos" className={single ? "" : "grid max-w-md grid-cols-2 gap-1.5 sm:grid-cols-3"}>
          {photos.map((f, i) => {
            const ratio = f.width && f.height ? f.width / f.height : undefined;
            return (
              <li key={f.id} className={single ? "max-w-full sm:max-w-sm" : ""}>
                <button
                  type="button"
                  onClick={() => setViewing(i)}
                  aria-label={`Open photo ${f.name}`}
                  className="group/photo relative block overflow-hidden rounded-xl border border-black/10 bg-black/5 dark:border-white/15 dark:bg-white/5"
                  style={single && ratio ? { aspectRatio: String(ratio), width: Math.min(384, Math.round(240 * ratio)), maxWidth: "100%" } : undefined}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/files/${f.id}?variant=thumb`}
                    alt={f.name}
                    loading="lazy"
                    decoding="async"
                    className={single ? (ratio ? "h-full w-full object-cover" : "max-h-60 max-w-full") : "aspect-square h-full w-full object-cover"}
                  />
                  <span aria-hidden="true" className="absolute inset-0 bg-black/0 transition-colors group-hover/photo:bg-black/10" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {files.filter(isAudio).map((f) => (
        <VoicePlayer key={f.id} id={f.id} name={f.name} durationMs={f.durationMs} voice={!!f.durationMs} />
      ))}
      {files.some((f) => !isImage(f) && !isAudio(f)) && (
        <ul aria-label="Files" className="flex flex-wrap gap-2">
          {files
            .filter((f) => !isImage(f) && !isAudio(f))
            .map((f) => (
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
            ))}
        </ul>
      )}
      {viewing !== null && (
        <PhotoViewer photos={photos.map((p) => ({ ...p, caption: `From ${author}` }))} start={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}

/** The "⋯" button on a message, with less common actions in a small menu. */
function MoreActions({ actions }: { actions: { label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        aria-label="More actions"
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-lg border border-black/10 bg-background py-1 shadow-lg dark:border-white/20">
          {actions.map((a) => (
            <li key={a.label} role="none">
              <button
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  a.run();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
              >
                {a.label === "Remind me" ? <ClockIcon size={14} /> : a.label === "Forward" ? <ForwardIcon size={14} /> : <QuoteIcon size={14} />}
                {a.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
