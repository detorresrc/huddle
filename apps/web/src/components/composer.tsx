"use client";

import { useRef, useState } from "react";
import { MAX_MESSAGE_LENGTH } from "@huddle/shared/events";

export function Composer({
  placeholder,
  onSend,
  onTyping,
}: {
  placeholder: string;
  onSend: (body: string) => Promise<string | undefined>;
  onTyping?: () => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const lastTyping = useRef(0);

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
    <div className="border-t border-black/10 p-3 dark:border-white/15">
      <textarea
        value={value}
        rows={2}
        maxLength={MAX_MESSAGE_LENGTH}
        placeholder={placeholder}
        aria-label={placeholder}
        className="input resize-none"
        onChange={(e) => {
          setValue(e.target.value);
          const now = Date.now();
          if (onTyping && now - lastTyping.current > 2500) {
            lastTyping.current = now;
            onTyping();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="opacity-50">Enter to send, Shift+Enter for a new line</span>
        {error && <span role="alert" className="text-red-600">{error}</span>}
      </div>
    </div>
  );
}
