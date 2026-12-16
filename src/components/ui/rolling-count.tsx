import { useEffect, useState, type CSSProperties } from "react";
import { MOTION, prefersReducedMotion } from "@/lib/motion";

/** A figure that rolls on to its next value; at rest it is plain text, so a line reads and copies as one. */
export function RollingCount({ value }: { value: number }) {
  const [roll, setRoll] = useState<{ from: number | null; to: number }>({ from: null, to: value });
  if (roll.to !== value) setRoll({ from: prefersReducedMotion() ? null : roll.to, to: value });
  useEffect(() => {
    if (roll.from === null) return;
    const id = setTimeout(() => setRoll({ from: null, to: roll.to }), MOTION.roll);
    return () => clearTimeout(id);
  }, [roll]);
  if (roll.from === null) return <>{value}</>;
  return (
    <span
      key={value}
      className="inline-grid overflow-clip align-bottom tabular-nums"
      style={{ "--roll": value < roll.from ? -1 : 1 } as CSSProperties}
    >
      <span className="col-start-1 row-start-1 animate-roll-in">{value}</span>
      {/* Drawn by the stylesheet's content rule rather than as text, so the line never reads as two figures. */}
      <span aria-hidden data-from={roll.from} className="col-start-1 row-start-1 animate-roll-out before:content-[attr(data-from)]" />
    </span>
  );
}
