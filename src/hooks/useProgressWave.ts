import { useState, type CSSProperties } from "react";
import { waveDelay } from "@/lib/motion";

/** What one mark of a progress row wears while the row answers a step forward; the key replays it on the next step. */
export interface MarkMotion {
  key: string;
  className?: string;
  style?: CSSProperties;
}

/** The wave through a title's marks when its count goes up; a row that mounts, or goes down, stays still. */
export function useProgressWave(done: number, total: number | null): (index: number) => MarkMotion {
  const [step, setStep] = useState<{ from: number | null; to: number; run: number }>({ from: null, to: done, run: 0 });
  if (step.to !== done) setStep({ from: done > step.to ? step.to : null, to: done, run: step.run + 1 });
  const { from, run } = step;
  return (index) => {
    if (from === null || index >= done) return { key: `${index}` };
    const key = `${index}-${run}`;
    const style = { "--mark-delay": `${waveDelay(Math.min(index, from), from)}ms` } as CSSProperties;
    // The last one turns the whole row gold for a moment instead of sending the wave.
    if (total !== null && done >= total) return { key, className: "mark-gild", style };
    return { key, className: index < from ? "mark-wave" : "mark-fill", style };
  };
}
