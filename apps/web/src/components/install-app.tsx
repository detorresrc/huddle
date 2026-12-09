"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "huddle:install-dismissed";
const DISMISS_DAYS = 30;

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function isIos() {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac, but has touch.
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60_000;
  } catch {
    return false;
  }
}

/**
 * Offers to install Huddle as an app. Chrome and Edge (Android, desktop) show their own install
 * dialog; on iPhone and iPad it explains Share → Add to Home Screen, which is also what makes
 * push notifications work there. Hidden once installed, or for 30 days after "Not now".
 */
export function InstallApp() {
  const [mode, setMode] = useState<"none" | "prompt" | "ios">("none");
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our button instead of the browser's mini bar
      setDeferred(e as InstallEvent);
      setMode("prompt");
    };
    const onInstalled = () => setMode("none");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // iOS has no install event; offer the instructions instead.
    const ios = setTimeout(() => {
      if (isIos()) setMode((m) => (m === "none" ? "ios" : m));
    }, 0);
    return () => {
      clearTimeout(ios);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* private mode */
    }
    setMode("none");
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome === "accepted") setMode("none");
  }

  if (mode === "none") return null;
  return (
    <div role="region" aria-label="Install Huddle" className="space-y-2 rounded-xl border border-brand-500/30 bg-brand-50 p-3 text-xs dark:bg-brand-500/10">
      <div className="flex items-start gap-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Get the Huddle app</p>
          <p className="text-muted">
            {mode === "ios" ? "Add it to your Home Screen to open it like an app and get notifications." : "Open Huddle in its own window, from your home screen or dock."}
          </p>
        </div>
      </div>
      {mode === "ios" && showSteps && (
        <ol className="list-decimal space-y-1 rounded-lg bg-background p-2.5 pl-6">
          <li>
            Tap the <strong>Share</strong> button{" "}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share icon" role="img" className="inline-block align-[-2px]">
              <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
            </svg>{" "}
            in Safari&apos;s toolbar.
          </li>
          <li>
            Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </li>
          <li>Open Huddle from your Home Screen and turn on notifications.</li>
        </ol>
      )}
      <div className="flex gap-2">
        {mode === "prompt" ? (
          <button type="button" onClick={() => void install()} className="btn-primary flex-1 px-3 py-1.5 text-xs">
            Install app
          </button>
        ) : (
          !showSteps && (
            <button type="button" onClick={() => setShowSteps(true)} className="btn-primary flex-1 px-3 py-1.5 text-xs">
              Show me how
            </button>
          )
        )}
        <button type="button" onClick={dismiss} className="btn-secondary px-3 py-1.5 text-xs">
          Not now
        </button>
      </div>
    </div>
  );
}
