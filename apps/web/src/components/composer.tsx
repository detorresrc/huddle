"use client";

import { useRef, useState } from "react";
import { MAX_MESSAGE_LENGTH } from "@huddle/shared/events";

type Person = { id: string; name: string };

// Text after the last "@" that is at the start of the text or follows whitespace.
const MENTION_QUERY = /(?:^|\s)@([^\n@]{0,40})$/;

export function Composer({
  placeholder,
  onSend,
  onTyping,
  mentionCandidates = [],
}: {
  placeholder: string;
  onSend: (body: string) => Promise<string | undefined>;
  onTyping?: () => void;
  mentionCandidates?: Person[];
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const lastTyping = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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

  async function submit() {
    const body = value.trim();
    if (!body || sending) return;
    setSending(true);
    setError(undefined);
    const err = await onSend(body);
    setSending(false);
    if (err) setError(err);
    else setValue("");
  }

  return (
    <div className="relative border-t border-black/10 p-3 dark:border-white/15">
      {showSuggestions && (
        <ul role="listbox" aria-label="Mention suggestions" className="absolute bottom-full left-3 z-10 mb-1 w-64 overflow-hidden rounded-lg border border-black/10 bg-background shadow-lg dark:border-white/20">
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
        <span className="opacity-50">Enter to send, Shift+Enter for a new line, @ to mention</span>
        {error && <span role="alert" className="text-red-600">{error}</span>}
      </div>
    </div>
  );
}
