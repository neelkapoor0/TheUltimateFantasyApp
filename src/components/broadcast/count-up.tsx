"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A number that counts up to its value on first paint, like a scoreboard
 * flipping over. Renders the final value on the server and for anyone who
 * prefers reduced motion.
 */
export function CountUp({ value, decimals = 1, durationMs = 900, className }: { value: number; decimals?: number; durationMs?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = from.current ?? 0;
    from.current = value;
    if (start === value) return;
    let frame = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / durationMs);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(start + (value - start) * eased);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);

  const text = shown.toFixed(decimals);
  return (
    <span className={className} aria-label={value.toFixed(decimals)}>
      <span aria-hidden>{text}</span>
    </span>
  );
}
