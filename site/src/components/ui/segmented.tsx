// Copied from src/components/ui/segmented.tsx; the site keeps its own copy on purpose.
import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { inkRun, lineOf, type Box } from "@/lib/inkLine";
import { animate, MOTION } from "@/lib/motion";
import { cn } from "@/lib/cn";

export interface Segment<T extends string> {
  value: T;
  label: ReactNode;
  /** Only needed when `label` is not plain text. */
  title?: string;
}

/** The chosen segment's box and the value it was measured for. */
interface Thumb<T extends string> extends Box {
  value: T;
}

/** Two to four exclusive views of one thing in a single bordered track; pills choose a value, this chooses a lens. */
export function Segmented<T extends string>({
  segments,
  value,
  onChange,
  className,
  fill = false,
  "aria-label": ariaLabel,
}: {
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  /** The track takes its container's width and the segments share it. */
  fill?: boolean;
  "aria-label"?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const [thumb, setThumb] = useState<Thumb<T> | null>(null);

  const groundRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  /** Where the thumb stood, so a change of value runs across and a resize just moves it. */
  const stood = useRef<Thumb<T> | null>(null);

  const measure = useCallback(() => {
    const el = refs.current.get(value);
    const next = el ? { value, left: el.offsetLeft, width: el.offsetWidth } : null;
    // The same box keeps its object, or the observer's first call would cancel the run that has just begun.
    setThumb((now) => (now && next && now.value === next.value && now.left === next.left && now.width === next.width ? now : next));
  }, [value]);
  useLayoutEffect(measure, [measure]);

  useLayoutEffect(() => {
    if (!thumb) return;
    const before = stood.current;
    stood.current = thumb;
    if (!before || before.value === thumb.value || !groundRef.current || !lineRef.current) return;
    const { ground, line } = inkRun(before, thumb);
    const timing = { duration: MOTION.ink, easing: "ease-in-out" };
    const runs = [animate(groundRef.current, ground, timing), animate(lineRef.current, line, timing)];
    return () => runs.forEach((run) => run?.cancel());
  }, [thumb]);

  // A font arriving or a label changing moves the segments without a new value, so the track is watched too.
  useLayoutEffect(() => {
    const ro = new ResizeObserver(measure);
    if (trackRef.current) ro.observe(trackRef.current);
    return () => ro.disconnect();
  }, [measure]);

  // Radio semantics: an arrow moves the choice and the focus together, wrapping at the ends.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const last = segments.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? (i === last ? 0 : i + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i === 0 ? last : i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    onChange(segments[next].value);
    refs.current.get(segments[next].value)?.focus();
  };

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("relative shrink-0 rounded-control border border-hair p-0.5", fill ? "flex" : "inline-flex", className)}
    >
      {thumb && (
        <>
          <span
            ref={groundRef}
            aria-hidden
            className="hc-edge pointer-events-none absolute inset-y-0.5 rounded-inner border border-transparent bg-surface-800"
            style={{ left: thumb.left, width: thumb.width }}
          />
          <span ref={lineRef} aria-hidden className="pointer-events-none absolute bottom-0.5 h-0.5 rounded-full bg-accent-400" style={lineOf(thumb)} />
        </>
      )}
      {segments.map((segment, i) => {
        const active = segment.value === value;
        return (
          <button
            key={segment.value}
            ref={(el) => {
              if (el) refs.current.set(segment.value, el);
              else refs.current.delete(segment.value);
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            title={segment.title}
            aria-label={segment.title}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => onChange(segment.value)}
            className={cn(
              "relative press coarse:hit-area grid h-7.5 min-w-7.5 place-items-center rounded-inner text-xs font-medium transition-surface",
              fill ? "flex-auto px-1" : "px-2.5",
              "focus-visible:outline-2 focus-visible:outline-accent-500",
              active ? "text-ink-100" : "text-ink-500 hover:text-ink-300",
              // Until the thumb is measured the chosen segment paints its own ground, so the first frame is not blank.
              active && !thumb && "bg-surface-800",
            )}
          >
            {segment.label}
          </button>
        );
      })}
    </div>
  );
}
