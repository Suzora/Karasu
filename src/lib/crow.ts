import { EASE, MOTION, animate } from "@/lib/motion";

/** The parts of a drawn crow that move on their own. */
export interface CrowParts {
  /** The whole bird; its origin is the spot its feet stand on. */
  root: HTMLElement;
  fly: Element;
  near: Element;
  far: Element;
  sit: Element;
}

const WINGS = [1, -0.5, 0.95, -0.35, 0.75, 0.62, 0.6, 0.95];
const WING_AT = [0, 0.13, 0.28, 0.4, 0.54, 0.68, 0.84, 1];
const CHANGE_MS = 110;

const done = (animation: Animation | null) => animation?.finished.catch(() => {}) ?? Promise.resolve();
export const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Two unhurried beats, a glide, the wings flare, and it sits. */
export async function land({ root, fly, near, far, sit }: CrowParts, from: { x: number; y: number }, ms: number = MOTION.land): Promise<void> {
  root.style.opacity = "1";
  const wings = WINGS.map((v, i) => ({ transform: `scaleY(${v})`, offset: WING_AT[i], easing: "ease-in-out" }));
  animate(near, wings, { duration: ms, fill: "forwards" });
  animate(far, wings, { duration: ms, fill: "forwards" });
  await done(
    animate(
      root,
      [
        { transform: `translate(${from.x}px, ${from.y}px) rotate(6deg)` },
        { transform: `translate(${from.x * 0.4}px, ${from.y * 0.28}px) rotate(9deg)`, offset: 0.55 },
        { transform: `translate(${from.x * 0.08}px, -9px) rotate(-30deg)`, offset: 0.86 },
        { transform: "translate(0, 0) rotate(-46deg)" },
      ],
      { duration: ms, easing: "cubic-bezier(0.3, 0.3, 0.4, 1)" },
    ),
  );
  const change: KeyframeAnimationOptions = { duration: CHANGE_MS, easing: "linear", fill: "forwards" };
  animate(fly, [{ transform: "rotate(-46deg)", opacity: 1 }, { transform: "rotate(-58deg) scale(0.8)", opacity: 0 }], change);
  for (const wing of [near, far]) animate(wing, [{ transform: "scaleY(0.95)" }, { transform: "scaleY(0.2) translateX(-6px)" }], change);
  await done(animate(sit, [{ opacity: 0, transform: "rotate(5deg)" }, { opacity: 1, transform: "none" }], change));
}

/** It looks down at what it sits on, and up again. */
export function look({ sit }: CrowParts): Promise<unknown> {
  const still = { transform: "rotate(0deg)", opacity: 1 };
  const down = { transform: "rotate(-4deg)", opacity: 1 };
  return done(animate(sit, [still, { ...down, offset: 0.3 }, { ...down, offset: 0.6 }, still], { duration: 1500, easing: "ease-in-out" }));
}

/** What it lands on gives a little, and the bird with it. */
export function give(...under: Element[]): void {
  for (const el of under) {
    animate(el, [{ translate: "0 0" }, { translate: "0 4px", offset: 0.3 }, { translate: "0 -1px", offset: 0.65 }, { translate: "0 0" }], {
      duration: 900,
      easing: "ease-in-out",
    });
  }
}

/** Leaves as quietly as it can. */
export const fade = (el: Element): Promise<unknown> =>
  done(animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: "linear", fill: "forwards" }));

const TAU = Math.PI * 2;

/** A single feather rocking down onto the spot its box is placed at, ever less the lower it gets. */
export function sink(el: Element, height: number): Promise<unknown> {
  const frames: Keyframe[] = [];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40;
    const left = 1 - t;
    const a = t * TAU * 1.75;
    const y = -height + height * (t + Math.sin(2 * a) * 0.035 * left);
    frames.push({
      transform: `translate(${(Math.sin(a) * 30 * left).toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(84 - Math.sin(a + 1.2) * 32 * left).toFixed(1)}deg)`,
      opacity: Math.min(1, t * 8),
    });
  }
  return done(animate(el, frames, { duration: MOTION.feather, fill: "forwards" }));
}

/** Draws a ring closed and lets it go. */
export async function drawRing(line: Element, ms: number): Promise<void> {
  await done(animate(line, [{ strokeDashoffset: 100, opacity: 1 }, { strokeDashoffset: 0, opacity: 1 }], { duration: ms, easing: EASE.glide, fill: "forwards" }));
  void done(animate(line, [{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: "linear", fill: "forwards" }));
}
