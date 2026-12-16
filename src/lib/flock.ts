const TAU = Math.PI * 2;

/** Smoothstep between two moments. */
export function smooth(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** A fixed scatter per bird and trait, so the flock flies the same way on every screen and in every test. */
export function scatter(i: number, trait = 1): number {
  const x = Math.sin(i * 127.1 + trait * 311.7) * 43758.5;
  return x - Math.floor(x);
}

/** Where one bird is at `t` of the round: around the middle, how near it is, and the wind it heads into. */
interface Place {
  x: number;
  y: number;
  near: number;
  wind: number;
}

/** The round: everyone circles, the flock draws into a wedge, flies so for a moment and lets go of it again. */
export function placeInFlock(i: number, t: number): Place {
  const side = i % 2 ? 1 : -1;
  const rank = Math.ceil(i / 2);
  const lag = rank * 0.012;
  const wedge = smooth(0.42 + lag, 0.56 + lag, t) * (1 - smooth(0.8 + lag, 0.94 + lag, t));
  const angle = scatter(i, 4) * TAU + TAU * 4 * t;
  const reach = 24 + scatter(i, 5) * 38;
  const tilt = 0.5 + scatter(i, 6) * 0.25;
  const circle = {
    x: Math.cos(angle) * reach * 1.25,
    y: Math.sin(angle) * reach * tilt + (scatter(i, 7) - 0.5) * 22,
    near: 0.95 + Math.sin(angle) * 0.22,
  };
  const line = { x: 52 - rank * 12.5, y: side * rank * 8.6 + Math.sin(t * TAU * 3 - rank * 0.5) * 3 };
  return {
    x: circle.x * (1 - wedge) + line.x * wedge,
    y: circle.y * (1 - wedge) + line.y * wedge,
    near: circle.near * (1 - wedge) + wedge * 1.05,
    wind: wedge * 9,
  };
}

/** The moment the wedge is complete, which is the picture that stands under Reduce motion. */
export const WEDGE_AT = 0.7;
const FRAMES = 120;

const frame = (p: Place, heading: number): Keyframe => ({
  transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${heading.toFixed(1)}deg) scale(${p.near.toFixed(2)})`,
  opacity: Math.min(1, 0.35 + p.near * 0.6).toFixed(2),
});

/** One bird's round as keyframes; it looks where it flies, and never turns the long way around. */
export function flight(i: number): Keyframe[] {
  const at = (k: number) => placeInFlock(i, ((k % FRAMES) + FRAMES) % FRAMES / FRAMES);
  const out: Keyframe[] = [];
  let last: number | null = null;
  for (let k = 0; k <= FRAMES; k++) {
    const before = at(k - 1);
    const here = at(k);
    const after = at(k + 1);
    let heading = (Math.atan2(after.y - before.y, after.x - before.x + here.wind) * 360) / TAU + 90;
    if (last !== null) {
      while (heading - last > 180) heading -= 360;
      while (last - heading > 180) heading += 360;
    }
    last = heading;
    out.push(frame(here, heading));
  }
  return out;
}

/** The bird at rest in the wedge, heading the way the wedge does. */
export function atRest(i: number): Keyframe {
  return frame(placeInFlock(i, WEDGE_AT), 90);
}
