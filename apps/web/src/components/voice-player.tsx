"use client";

import { useEffect, useRef, useState } from "react";

export const formatDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Play button, progress bar and time for a voice message or audio file. */
export function VoicePlayer({ id, name, durationMs, voice }: { id: string; name: string; durationMs?: number | null; voice: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  // Recorded WebM often has no length in the file; the recorder's measurement comes first.
  const [length, setLength] = useState(durationMs ?? 0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => setPosition(a.currentTime * 1000);
    const onMeta = () => {
      if (Number.isFinite(a.duration) && a.duration > 0 && !durationMs) setLength(a.duration * 1000);
    };
    const onEnd = () => {
      setPlaying(false);
      setPosition(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => {
      setPlaying(true);
      // One clip at a time.
      document.querySelectorAll("audio").forEach((other) => other !== a && other.pause());
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("pause", onPause);
    a.addEventListener("play", onPlay);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("play", onPlay);
    };
  }, [durationMs]);

  function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setFailed(true));
    else a.pause();
  }

  function seek(e: React.MouseEvent<HTMLDivElement>) {
    const a = audioRef.current;
    if (!a || !length) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = (Math.min(Math.max(0, e.clientX - r.left), r.width) / r.width) * (length / 1000);
  }

  const progress = length ? Math.min(1, position / length) : 0;
  return (
    <div data-voice={voice || undefined} className="flex w-72 max-w-full items-center gap-3 rounded-2xl border border-black/10 bg-surface px-3 py-2 dark:border-white/15">
      <audio ref={audioRef} src={`/api/files/${id}`} preload="metadata" onError={() => setFailed(true)} />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : `Play ${voice ? "voice message" : name}`}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white hover:bg-brand-700"
      >
        {playing ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="translate-x-px">
            <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
          </svg>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{voice ? "Voice message" : name}</p>
        <div
          role="slider"
          aria-label="Position"
          aria-valuemin={0}
          aria-valuemax={Math.round(length / 1000)}
          aria-valuenow={Math.round(position / 1000)}
          tabIndex={-1}
          onClick={seek}
          className="mt-1.5 h-1.5 cursor-pointer rounded-full bg-black/10 dark:bg-white/15"
        >
          <div className="h-full rounded-full bg-brand-600" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted">
        {failed ? "Can't play" : formatDuration(playing || position ? position : length)}
      </span>
    </div>
  );
}
