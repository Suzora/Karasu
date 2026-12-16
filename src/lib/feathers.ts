import { scatter } from "@/lib/flock";

const TAU = Math.PI * 2;
const STEPS = 60;

export interface Fall {
  scale: number;
  gold: boolean;
  duration: number;
  delay: number;
  frames: Keyframe[];
}

/** Feather `i` of `count` across a window: it rocks, drifts and turns on its way down, the small ones slower. */
export function fall(i: number, count: number, width: number, height: number): Fall {
  const scale = 0.5 + scatter(i, 11) * 0.45;
  const swings = 2 + scatter(i, 12) * 1.6;
  const reach = 22 + scatter(i, 13) * 34;
  const phase = scatter(i, 14) * TAU;
  const start = ((i + 0.5) / count) * width + (scatter(i, 15) - 0.5) * 40;
  const side = i % 4 < 2 ? 1 : -1;
  const drift = (scatter(i, 16) - 0.5) * 70;
  const wobble = (a: number) => (Math.sin(2 * a) / (2 * swings * TAU)) * 0.75;
  const frames = Array.from({ length: STEPS + 1 }, (_, k): Keyframe => {
    const t = k / STEPS;
    const a = phase + t * swings * TAU;
    const x = start + drift * t + Math.sin(a) * reach;
    const y = -90 + (height + 120) * (t + wobble(a) - wobble(phase));
    return {
      transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(side * 78 - Math.cos(a) * 30).toFixed(1)}deg) rotateY(${(Math.sin(a * 0.5 + phase) * 48).toFixed(0)}deg)`,
      opacity: t < 0.04 ? t * 25 : t > 0.9 ? (1 - t) * 10 : 1,
    };
  });
  return {
    scale,
    gold: i % 2 === 1,
    duration: 4200 + (1 - scale) * 2400 + scatter(i, 17) * 700,
    delay: 250 + scatter(i, 18) * 1300,
    frames,
  };
}
