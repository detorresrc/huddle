"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type Photo = { id: string; name: string; width?: number | null; height?: number | null; caption?: string };

/**
 * Full-screen photo viewer: the full-size photo, previous/next (buttons, arrow keys, swipe),
 * download, and close (button, Escape, tap outside).
 */
export function PhotoViewer({ photos, start, onClose }: { photos: Photo[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [loaded, setLoaded] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const photo = photos[index];
  const many = photos.length > 1;

  const go = (step: number) => setIndex((i) => (i + step + photos.length) % photos.length);
  // The latest onClose, so the keyboard handler is set up once per opening.
  const closeFn = useRef(onClose);
  useEffect(() => {
    closeFn.current = onClose;
  });

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeFn.current();
      else if (e.key === "ArrowRight") setIndex((i) => (i + 1) % photos.length);
      else if (e.key === "ArrowLeft") setIndex((i) => (i - 1 + photos.length) % photos.length);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [photos.length]);

  if (!photo) return null;
  const button = "flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${photos.length}: ${photo.name}`}
      className="fixed inset-0 z-[120] flex flex-col bg-black text-white"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const t = touch.current;
        touch.current = null;
        if (!t) return;
        const dx = e.changedTouches[0].clientX - t.x;
        const dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose(); // swipe down closes
      }}
    >
      <div className="flex items-center gap-3 p-3" style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
        <div className="min-w-0 flex-1 text-sm">
          <p className="truncate font-medium">{photo.name}</p>
          <p className="truncate text-white/60">{many ? `${index + 1} of ${photos.length}` : photo.caption}</p>
        </div>
        <a href={`/api/files/${photo.id}?download=1`} aria-label="Download" title="Download" className={button}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
          </svg>
        </a>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className={button}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {loaded !== photo.id && (
          <span aria-hidden="true" className="absolute h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white" />
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={photo.id}
          src={`/api/files/${photo.id}`}
          alt={photo.name}
          onLoad={() => setLoaded(photo.id)}
          className={`max-h-full max-w-full select-none object-contain transition-opacity ${loaded === photo.id ? "opacity-100" : "opacity-0"}`}
        />
        {many && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={`${button} absolute left-3 top-1/2 hidden -translate-y-1/2 sm:flex`}>
              ‹
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next photo" className={`${button} absolute right-3 top-1/2 hidden -translate-y-1/2 sm:flex`}>
              ›
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
