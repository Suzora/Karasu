/** The app's `lib/motion`, reduced to what the page plays: each scene asks here first. */

export const MOTION = {
  ink: 760,
  lid: 820,
  lidPhone: 620,
  lidBack: 0.72,
  ring: 620,
  ringFirst: 1050,
  land: 2000,
} as const;

export const EASE = {
  calm: "cubic-bezier(0.22, 0.8, 0.26, 1)",
  glide: "cubic-bezier(0.45, 0.05, 0.35, 1)",
} as const;

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function canAnimate(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function" && !prefersReducedMotion();
}

/** A Web Animation, or null where motion is unwelcome or the engine has none. */
export function animate(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  return canAnimate() ? el.animate(keyframes, options) : null;
}

/** The phone's width, where the crow stays away and the lid only lifts. */
export const isNarrow = () => matchMedia("(max-width: 767px)").matches;
