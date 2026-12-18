import type { CSSProperties } from "react";

/** How much smaller a blurred layer is drawn before it is scaled up, so the blur runs over a fraction of the pixels. */
const SHRINK = 8;

/** A layer a tenth larger than its frame, blurred at an eighth of the size and scaled up: the look of a full-size blur. */
export function shrunkBlur(radius: number): CSSProperties {
  const side = `${110 / SHRINK}%`;
  return { left: "-5%", top: "-5%", width: side, height: side, transform: `scale(${SHRINK})`, transformOrigin: "0 0", filter: `blur(${radius / SHRINK}px)` };
}
