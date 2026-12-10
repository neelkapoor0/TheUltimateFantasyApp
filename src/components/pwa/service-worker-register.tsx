"use client";

import { useEffect } from "react";

/** Registers /sw.js (offline fallback + push notifications) in production. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not fatal: the app works without a service worker.
    });
  }, []);
  return null;
}
