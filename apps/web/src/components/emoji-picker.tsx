"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EMOJI_CATEGORIES, searchEmoji, type EmojiEntry } from "@huddle/shared/emoji";

const WIDTH = 320;
const HEIGHT = 340;

/**
 * Emoji grid with search. Rendered at the top of the page (portal) next to `anchor`, so scroll
 * containers can't clip it; on narrow screens it sits at the bottom like a sheet.
 */
export function EmojiPicker({
  anchor,
  onPick,
  onClose,
  label = "Choose an emoji",
}: {
  anchor: HTMLElement;
  onPick: (emoji: string) => void;
  onClose: () => void;
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("touchstart", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("touchstart", onDown);
    };
  }, [anchor, onClose]);

  // Placement is worked out once, when the picker opens.
  const [style] = useState<React.CSSProperties>(() => {
    if (window.innerWidth < 640) return { left: 8, right: 8, bottom: 8 };
    const r = anchor.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.right - WIDTH), window.innerWidth - WIDTH - 8);
    const below = r.bottom + 6;
    const top = below + HEIGHT < window.innerHeight - 8 ? below : Math.max(8, r.top - HEIGHT - 6);
    return { left, top, width: WIDTH };
  });

  const results = query.trim() ? searchEmoji(query) : null;
  const button = (x: EmojiEntry) => (
    <button
      key={x.e}
      type="button"
      title={x.name}
      aria-label={x.name}
      onClick={() => {
        onPick(x.e);
        onClose();
      }}
      className="flex h-9 w-9 items-center justify-center rounded text-xl hover:bg-black/10 focus-visible:bg-black/10 dark:hover:bg-white/10"
    >
      {x.e}
    </button>
  );

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      style={{ ...style, maxHeight: HEIGHT }}
      className="fixed z-[120] flex flex-col rounded-xl border border-black/10 bg-background text-foreground shadow-xl dark:border-white/20"
    >
      <div className="border-b border-black/10 p-2 dark:border-white/15">
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search emoji"
          aria-label="Search emoji"
          className="input py-1.5"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {results ? (
          results.length ? (
            <div className="grid grid-cols-8 gap-0.5">{results.map(button)}</div>
          ) : (
            <p className="p-2 text-sm opacity-60">No emoji match “{query}”.</p>
          )
        ) : (
          EMOJI_CATEGORIES.map((c) => (
            <section key={c.label} aria-label={c.label} className="mb-2">
              <h3 className="px-1 pb-1 text-xs font-medium opacity-60">{c.label}</h3>
              <div className="grid grid-cols-8 gap-0.5">{c.emoji.map(button)}</div>
            </section>
          ))
        )}
      </div>
    </div>,
    document.body,
  );
}
