"use client";

import { useEffect, useState } from "react";

/** Fills in the browser's time zone so lock times and reminders are local. */
export function TimeZoneInput({ defaultValue = "UTC" }: { defaultValue?: string }) {
  const [tz, setTz] = useState(defaultValue);
  useEffect(() => {
    if (defaultValue !== "UTC") return;
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) {
      const id = window.setTimeout(() => setTz(detected), 0);
      return () => window.clearTimeout(id);
    }
  }, [defaultValue]);
  return <input type="hidden" name="timeZone" value={tz} />;
}
