/** The one reduce-motion answer for what CSS cannot see: View Transitions, WAAPI, scroll handlers and timeouts ask here. */

/** Either source is enough; the toggle only ever adds to the OS setting. */
export function reducedMotion(toggleOn: boolean, osPrefers: boolean): boolean {
  return toggleOn || osPrefers;
}

/** Reads the live setting from the DOM rather than the store, so it works outside React before any component runs. */
export function prefersReducedMotion(): boolean {
  if (typeof document === "undefined") return false;
  return reducedMotion(
    document.documentElement.hasAttribute("data-reduce-motion"),
    typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}

/** `ms`, or 0 under reduced motion, so JS-held durations keep one code path instead of a branch that can drift. */
export function motionDuration(
  ms: number,
  reduced = prefersReducedMotion(),
): number {
  return reduced ? 0 : ms;
}

/** One rhythm for every staggered entrance; the skeleton shimmer shares the cycle but not the step. */
export const STAGGER_STEP_MS = 45;
export const STAGGER_CYCLE = 6;

/** The shimmer's phase step; looser than an entrance step because a loop phase is not an arrival. */
const SKELETON_STEP_MS = 90;
/** The shimmer's phase offset for cell `index`; no reduced-motion branch, since the CSS collapse already zeroes it. */
export function skeletonDelay(index: number): number {
  return (index % STAGGER_CYCLE) * SKELETON_STEP_MS;
}

/** The cycled stagger delay for item `index`; zero under reduced motion, or a collapsed stagger becomes a staggered wait. */
export function staggerDelay(
  index: number,
  reduced = prefersReducedMotion(),
): number {
  return motionDuration((index % STAGGER_CYCLE) * STAGGER_STEP_MS, reduced);
}

/** How long a whole chart series has to finish arriving. */
export const SERIES_WINDOW_MS = 260;

/** The delay for item `index` of a `count`-item series, compressed to fit the window; a chart must never wrap to zero. */
export function seriesDelay(
  index: number,
  count: number,
  reduced = prefersReducedMotion(),
): number {
  if (index <= 0 || count <= 1) return 0;
  const step = Math.min(STAGGER_STEP_MS, SERIES_WINDOW_MS / (count - 1));
  return motionDuration(Math.round(index * step), reduced);
}

/** How long a wave takes to reach the new mark: twelve marks at 32 ms each, and a longer row closes up to fit. */
const WAVE_WINDOW_MS = 384;
const WAVE_STEP_MS = 32;

/** When the wave reaches mark `index` of the `count` it runs through; the new mark's own index is `count`. */
export function waveDelay(index: number, count: number): number {
  return count <= 0 ? 0 : Math.round(index * Math.min(WAVE_STEP_MS, WAVE_WINDOW_MS / count));
}

/** The motion that JavaScript holds, in milliseconds; what CSS draws takes its length from the tokens in `index.css`. */
export const MOTION = {
  /** Equal to `--duration-roll`, after which the figure is plain text again. */
  roll: 560,
  /** The thumb of a switch running out into its line, across, and filling the next segment. */
  ink: 760,
  /** The wing across the page, the cover opening as a lid, and the phone's, which only lifts. */
  wing: 440,
  lid: 820,
  lidPhone: 620,
  /** Closing takes this share of the way there, and a page left without its cover fades this fast. */
  lidBack: 0.72,
  leave: 160,
  /** One element of a page gliding into place behind the wing, when the first starts and the step to the next. */
  trail: 760,
  trailStart: 60,
  trailStep: 65,
  /** The words of an opened title rising, and the step between them. */
  rise: 380,
  riseStep: 38,
  /** A card dealt from the pile, the step between two, and the most the whole deal may spread over. */
  deal: 640,
  dealStep: 75,
  dealWindow: 900,
  /** One round of the loading flock. */
  flock: 6400,
  /** The ring around a recognised playback, longer on the day's first, and the crow's way down to it. */
  ring: 620,
  ringFirst: 1050,
  land: 2000,
  /** A feather sinking onto the window, and how long it or the crow stays there. */
  feather: 1900,
  stay: 2400,
  /** A cover gliding to its new place, the step between two, and the most the steps may add up to. */
  reorder: 860,
  reorderStep: 35,
  reorderWindow: 420,
} as const;

export const EASE = {
  /** `--ease-calm` and `--ease-glide`, for the animations the stylesheet cannot name. */
  calm: "cubic-bezier(0.22, 0.8, 0.26, 1)",
  glide: "cubic-bezier(0.45, 0.05, 0.35, 1)",
} as const;

/** The delay of item `index` of `count` at `step`, closed up so the last one starts inside `window`. */
export function packedDelay(index: number, count: number, step: number, window: number): number {
  return count <= 1 ? 0 : Math.round(index * Math.min(step, window / (count - 1)));
}

/** Whether a scene JavaScript plays has anything to play on: motion is wanted and the engine can. */
export function canAnimate(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function" && !prefersReducedMotion();
}

/** A Web Animation that asks the reduce-motion setting first, and does nothing where the engine has none. */
export function animate(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (typeof el.animate !== "function" || prefersReducedMotion()) return null;
  return el.animate(keyframes, options);
}
