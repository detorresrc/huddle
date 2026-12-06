"use client";

import { useState } from "react";

/** A full, selectable link with a Copy button. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard access can be unavailable (e.g. plain http); fall back to selecting the text.
      const range = document.createRange();
      const el = document.getElementById("invite-link-text");
      if (!el) return;
      range.selectNodeContents(el);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-1">
      <code id="invite-link-text" className="block select-all break-all rounded bg-black/5 p-2 dark:bg-white/10">
        {url}
      </code>
      <button type="button" onClick={copy} className="btn-primary w-full py-1 text-xs" aria-live="polite">
        {copied ? "Copied!" : "Copy invite link"}
      </button>
    </div>
  );
}
