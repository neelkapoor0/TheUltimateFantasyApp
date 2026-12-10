/**
 * A one-time burst of confetti, CSS only (no JS). Hidden for reduced motion.
 * Positions come from a fixed seed so server and client markup match.
 */
const COLORS = ["var(--accent)", "var(--color-gold)", "#ffffff", "var(--color-live)", "#60a5fa"];

function makePieces(count: number, seed: number) {
  let s = seed;
  const rand = () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s / 2 ** 32;
  };
  return Array.from({ length: count }, () => ({
    left: rand() * 100,
    delay: rand() * 0.8,
    dur: 2.2 + rand() * 1.6,
    drift: (rand() - 0.5) * 30,
    spin: 360 + rand() * 720,
    w: 6 + rand() * 6,
  }));
}

const PIECES = makePieces(36, 7);

export function Confetti() {
  return (
    <div aria-hidden className="confetti pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {PIECES.map(({ left, delay, dur, drift, spin, w }, i) => {
        return (
          <span
            key={i}
            className="absolute top-0 block rounded-[2px]"
            style={
              {
                left: `${left}%`,
                width: w,
                height: w * 0.45,
                background: COLORS[i % COLORS.length],
                animation: `confetti-fall ${dur}s cubic-bezier(0.25, 0.6, 0.4, 1) ${delay}s 1 both`,
                "--drift": `${drift}vw`,
                "--spin": `${spin}deg`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
