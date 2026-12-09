"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_ATTACHMENTS, MAX_MESSAGE_LENGTH, type FileDTO } from "@huddle/shared/events";
import { readDraft, writeDraft } from "@/lib/drafts";
import { formatSize, uploadFile } from "@/lib/upload";
import { EmojiPicker } from "./emoji-picker";
import { CloseIcon, PaperclipIcon, SmileIcon } from "./icons";

type Person = { id: string; name: string };

type Pending = {
  key: string;
  name: string;
  size: number;
  progress: number;
  file?: FileDTO;
  error?: string;
};

// Text after the last "@" that is at the start of the text or follows whitespace.
const MENTION_QUERY = /(?:^|\s)@([^\n@]{0,40})$/;

export function Composer({
  channelId,
  placeholder,
  onSend,
  onTyping,
  mentionCandidates = [],
  draftKey,
  onBuzz,
}: {
  channelId: string;
  placeholder: string;
  onSend: (body: string, fileIds: string[]) => Promise<string | undefined>;
  onTyping?: () => void;
  mentionCandidates?: Person[];
  /** Where to keep the unsent text (see lib/drafts). No drafts without it. */
  draftKey?: string;
  /** Sends a Buzz; resolves with an error message, or undefined. Shows the Buzz button. */
  onBuzz?: () => Promise<string | undefined>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const lastTyping = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);

  // Drafts: load after the first render (the server can't see them), then save on every change.
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!draftKey) return;
    const id = setTimeout(() => {
      const saved = readDraft(draftKey);
      if (saved) setValue((v) => v || saved);
      draftLoaded.current = true;
    }, 0);
    return () => clearTimeout(id);
  }, [draftKey]);
  useEffect(() => {
    if (draftKey && draftLoaded.current) writeDraft(draftKey, value);
  }, [draftKey, value]);

  /** Puts text at the cursor, as if typed. */
  function insertAtCursor(text: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    if (next.length > MAX_MESSAGE_LENGTH) return;
    setValue(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  const uploading = pending.some((p) => !p.file && !p.error);
  const ready = pending.filter((p) => p.file);

  function addFiles(list: FileList | File[]) {
    const incoming = [...list];
    setError(undefined);
    const room = MAX_ATTACHMENTS - pending.length;
    if (incoming.length > room) setError(`You can attach up to ${MAX_ATTACHMENTS} files`);
    for (const file of incoming.slice(0, Math.max(room, 0))) {
      const key = crypto.randomUUID();
      setPending((p) => [...p, { key, name: file.name, size: file.size, progress: 0 }]);
      uploadFile(channelId, file, (progress) =>
        setPending((p) => p.map((x) => (x.key === key ? { ...x, progress } : x))),
      )
        .then((dto) => setPending((p) => p.map((x) => (x.key === key ? { ...x, file: dto, progress: 1 } : x))))
        .catch((e: Error) => setPending((p) => p.map((x) => (x.key === key ? { ...x, error: e.message } : x))));
    }
  }

  function removePending(item: Pending) {
    setPending((p) => p.filter((x) => x.key !== item.key));
    if (item.file) void fetch(`/api/files/${item.file.id}`, { method: "DELETE" });
  }

  const query = MENTION_QUERY.exec(value)?.[1];
  const suggestions =
    query === undefined
      ? []
      : mentionCandidates.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 5);
  const showSuggestions = suggestions.length > 0;

  function pick(person: Person) {
    const next = value.replace(MENTION_QUERY, (m) => `${m.startsWith("@") ? "" : m[0]}@${person.name} `);
    setValue(next);
    setHighlight(0);
    textareaRef.current?.focus();
  }

  async function buzz() {
    if (!onBuzz || sending) return;
    setSending(true);
    setError(undefined);
    const err = await onBuzz();
    setSending(false);
    if (err) setError(err);
    return err;
  }

  async function submit() {
    const body = value.trim();
    // "/buzz" on its own line works like the button.
    if (onBuzz && body.toLowerCase() === "/buzz" && ready.length === 0) {
      if (!(await buzz())) setValue("");
      return;
    }
    if ((!body && ready.length === 0) || sending || uploading) return;
    setSending(true);
    setError(undefined);
    const err = await onSend(body, ready.map((p) => p.file!.id));
    setSending(false);
    if (err) setError(err);
    else {
      setValue("");
      setPending((p) => p.filter((x) => x.error)); // keep failed ones visible until dismissed
    }
  }

  return (
    <div
      className={`relative border-t p-3 ${dragging ? "border-blue-500 bg-blue-500/5" : "border-black/10 dark:border-white/15"}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      {showSuggestions && (
        <ul role="listbox" aria-label="Mention suggestions" className="absolute bottom-full left-3 z-10 mb-1 w-64 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border border-black/10 bg-background shadow-lg dark:border-white/20">
          {suggestions.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === highlight}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              className={`cursor-pointer px-3 py-1.5 text-sm ${i === highlight ? "bg-blue-500/15" : ""}`}
            >
              @{p.name}
            </li>
          ))}
        </ul>
      )}
      {pending.length > 0 && (
        <ul aria-label="Attachments" className="mb-2 flex flex-wrap gap-2">
          {pending.map((p) => (
            <li key={p.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-xs ${p.error ? "border-red-500" : "border-black/15 dark:border-white/20"}`}>
              <PaperclipIcon size={14} className="inline-block shrink-0 opacity-60" />
              <span className="max-w-40 truncate" title={p.name}>{p.name}</span>
              <span className="opacity-60">
                {p.error ? p.error : p.file ? formatSize(p.size) : `${Math.round(p.progress * 100)}%`}
              </span>
              <button type="button" onClick={() => removePending(p)} aria-label={`Remove ${p.name}`} className="opacity-60 hover:opacity-100"><CloseIcon size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <textarea
        ref={textareaRef}
        value={value}
        rows={2}
        maxLength={MAX_MESSAGE_LENGTH}
        placeholder={placeholder}
        aria-label={placeholder}
        className="input resize-none"
        onChange={(e) => {
          setValue(e.target.value);
          setHighlight(0);
          const now = Date.now();
          if (onTyping && now - lastTyping.current > 2500) {
            lastTyping.current = now;
            onTyping();
          }
        }}
        onKeyDown={(e) => {
          if (showSuggestions) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight((h) => (h + 1) % suggestions.length);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(suggestions[highlight]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setValue((v) => v.replace(MENTION_QUERY, (m) => (m.startsWith("@") ? "" : m[0])));
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="flex items-center gap-3">
          <button type="button" aria-label="Attach files" onClick={() => fileInputRef.current?.click()} className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"><PaperclipIcon size={18} /></button>
          <button
            type="button"
            aria-label="Insert emoji"
            aria-expanded={!!emojiAnchor}
            onClick={(e) => setEmojiAnchor(emojiAnchor ? null : e.currentTarget)}
            className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          >
            <SmileIcon size={18} />
          </button>
          {onBuzz && (
            <button
              type="button"
              aria-label="Buzz"
              title="Buzz! Shake everyone's screen in this conversation"
              disabled={sending}
              onClick={() => void buzz()}
              className="flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-amber-600 opacity-80 hover:bg-amber-500/10 hover:opacity-100 disabled:opacity-40 dark:text-amber-400"
            >
              <span aria-hidden="true">📳</span>
              <span className="text-xs tracking-wide">BUZZ</span>
            </button>
          )}
          {emojiAnchor && (
            <EmojiPicker anchor={emojiAnchor} label="Insert emoji" onPick={insertAtCursor} onClose={() => setEmojiAnchor(null)} />
          )}
          <span className="hidden opacity-50 sm:inline">Enter to send, Shift+Enter for a new line, @ to mention, **bold**, _italic_, `code`</span>
        </span>
        {error && <span role="alert" className="text-red-600">{error}</span>}
      </div>
    </div>
  );
}
