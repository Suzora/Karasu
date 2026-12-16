import { progressMarks } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { useProgressWave } from "@/hooks/useProgressWave";

/** Progress under a cover: a tick per episode where they fit, a bar past that; the one form every cover caption uses. */
export function ProgressMarks({ progress, total }: { progress: number; total: number | null }) {
  const marks = progressMarks(progress, total);
  const wave = useProgressWave(progress, total);
  return marks.kind === "ticks" ? (
    <div aria-hidden className="flex gap-px">
      {Array.from({ length: marks.total }, (_, i) => ({ i, ...wave(i) })).map(({ i, key, className, style }) => (
        <span key={key} style={style} data-tick={i < marks.done ? "done" : "left"} className={cn("h-1 flex-1 rounded-mark", className, i < marks.done ? "bg-accent-400" : "bg-surface-700")} />
      ))}
    </div>
  ) : (
    <div aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-700">
      <div className="h-full rounded-full bg-accent-400 transition-[width] duration-(--duration-roll) ease-calm" style={{ width: `${marks.share * 100}%` }} />
    </div>
  );
}
