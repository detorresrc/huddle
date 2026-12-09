"use client";

import { useEffect } from "react";

/** Registers the service worker on every page: needed to install Huddle as an app and for push. */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* not available (private browsing, old browser): the site still works */
    });
  }, []);
  return null;
}
