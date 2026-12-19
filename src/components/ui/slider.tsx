import { Slider as Base } from "@base-ui/react/slider";

/** Two thumbs on one track. It reports every move, and the span once it is let go, so a drag is one decision. */
export function RangeSlider({
  value,
  min,
  max,
  largeStep,
  labels,
  marks = [],
  onChange,
  onCommit,
}: {
  value: readonly [number, number];
  min: number;
  max: number;
  /** What Page Up and Page Down move by. */
  largeStep?: number;
  /** The thumbs' names, the lower one first. */
  labels: readonly [string, string];
  /** Values written under the track. */
  marks?: readonly number[];
  onChange: (value: [number, number]) => void;
  onCommit: (value: [number, number]) => void;
}) {
  const pair = (v: number | readonly number[]): [number, number] => (typeof v === "number" ? [v, v] : [v[0], v[1]]);
  return (
    <Base.Root thumbCollisionBehavior="swap" value={value} min={min} max={max} largeStep={largeStep} onValueChange={(v) => onChange(pair(v))} onValueCommitted={(v) => onCommit(pair(v))}>
      <Base.Control className="flex h-8 w-full touch-none select-none items-center coarse:h-11">
        <Base.Track className="h-1 w-full rounded-full bg-surface-800">
          <Base.Indicator className="rounded-full bg-accent-500" />
          {labels.map((label, i) => (
            <Base.Thumb
              key={label}
              index={i}
              aria-label={label}
              className="size-5 cursor-grab rounded-full border-2 border-accent-500 bg-surface-900 coarse:size-6 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-500 data-dragging:cursor-grabbing"
            />
          ))}
        </Base.Track>
      </Base.Control>
      {marks.length > 0 && (
        <div aria-hidden className="relative h-4 text-2xs tabular-nums text-ink-600">
          {marks.map((m) => (
            <span key={m} className="absolute -translate-x-1/2" style={{ left: `${((m - min) / (max - min)) * 100}%` }}>
              {m}
            </span>
          ))}
        </div>
      )}
    </Base.Root>
  );
}
