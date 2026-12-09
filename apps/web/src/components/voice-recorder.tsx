"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "@huddle/shared/events";
import { formatDuration } from "./voice-player";

/** The first recording format this browser supports: Opus in WebM (Chrome, Firefox), else MP4/AAC (Safari). */
function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/**
 * Records a voice message. Tap the mic to start; then send or cancel. Stops on its own at
 * five minutes. Hands the recording to `onDone` as a file with its length.
 */
export function VoiceRecorder({ onDone, disabled }: { onDone: (file: File, durationMs: number) => void; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "recording">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string>();
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const keep = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(
    () => () => {
      clearInterval(timer.current);
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  async function start() {
    setError(undefined);
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't record audio.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Microphone access is blocked. Allow it in your browser's site settings."
          : "No microphone was found.",
      );
      return;
    }
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32_000 } : undefined);
    chunks.current = [];
    keep.current = false;
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(timer.current);
      const durationMs = Date.now() - startedAt.current;
      setState("idle");
      setElapsed(0);
      if (!keep.current || durationMs < 700) return; // cancelled, or an accidental tap
      const type = (rec.mimeType || mime || "audio/webm").split(";")[0];
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
      onDone(new File(chunks.current, `Voice message ${stamp}.${ext}`, { type }), durationMs);
    };
    recorder.current = rec;
    startedAt.current = Date.now();
    rec.start(1000);
    setState("recording");
    timer.current = setInterval(() => {
      const ms = Date.now() - startedAt.current;
      setElapsed(ms);
      if (ms >= MAX_VOICE_SECONDS * 1000) stop(true);
    }, 250);
  }

  function stop(send: boolean) {
    keep.current = send;
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  if (state === "recording") {
    return (
      <div role="group" aria-label="Recording a voice message" className="flex items-center gap-2 rounded-full bg-red-500/10 py-0.5 pl-2.5 pr-1 text-xs">
        <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
        <span role="timer" className="tabular-nums font-medium text-red-700 dark:text-red-400">
          {formatDuration(elapsed)}
        </span>
        <button type="button" onClick={() => stop(false)} className="rounded-full px-2 py-1 text-muted hover:bg-black/5 dark:hover:bg-white/10">
          Cancel
        </button>
        <button type="button" onClick={() => stop(true)} className="btn-primary rounded-full px-3 py-1 text-xs">
          Send
        </button>
      </div>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        aria-label="Record a voice message"
        title="Record a voice message"
        disabled={disabled}
        onClick={() => void start()}
        className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 disabled:opacity-30 dark:hover:bg-white/10"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
        </svg>
      </button>
      {error && <span role="alert" className="text-red-600">{error}</span>}
    </span>
  );
}
