import type { EventId } from "@/lib/events";
import { scatter } from "@/lib/flock";

/** What drifts over the Overview on a festive day, where each piece is at a moment, and when it all comes to rest. */

export type Shape =
  | "flake" | "dot" | "spark" | "burst" | "petal" | "leaf" | "clover" | "lantern" | "flame" | "star" | "wish" | "moon" | "bat"
  | "confetti" | "balloon" | "heart" | "flower" | "feather" | "sun" | "fish" | "note" | "paw";

/** The palette steps in `index.css`, each with a lighter and a darker reading for the two themes. */
export type Hue = "snow" | "gold" | "rose" | "blue" | "green" | "orange" | "violet";

type Path = "fall" | "rise" | "fly" | "glow";

interface Scene {
  shapes: Shape[];
  hues: Hue[];
  path: Path;
}

const snow: Scene = { shapes: ["flake", "dot", "flake"], hues: ["snow", "blue"], path: "fall" };
const sparks: Scene = { shapes: ["spark", "burst"], hues: ["gold", "rose", "blue", "snow"], path: "glow" };
const petals = (...hues: Hue[]): Scene => ({ shapes: ["petal"], hues, path: "fall" });
const lanterns = (...hues: Hue[]): Scene => ({ shapes: ["lantern", "dot"], hues, path: "rise" });
const flames: Scene = { shapes: ["flame", "dot"], hues: ["gold", "orange"], path: "rise" };

/** The occasions with a scene of their own; the others have their sign beside the wordmark alone. */
export const SCENES: Partial<Record<EventId, Scene>> = {
  nicholas: snow,
  christmasEve: snow,
  christmas: snow,
  betweenYears: snow,
  newYear: sparks,
  newYearsEve: sparks,
  birthday: { shapes: ["balloon", "confetti", "confetti"], hues: ["rose", "gold", "blue", "green"], path: "rise" },
  valentines: { shapes: ["petal", "heart"], hues: ["rose"], path: "fall" },
  hinamatsuri: petals("rose", "snow"),
  womenDay: petals("gold", "violet"),
  easter: petals("gold", "rose", "green"),
  diaDeMuertos: petals("orange", "gold"),
  stPatrick: { shapes: ["clover"], hues: ["green"], path: "fall" },
  earthDay: { shapes: ["leaf"], hues: ["green"], path: "fall" },
  thanksgiving: { shapes: ["leaf"], hues: ["orange", "gold"], path: "fall" },
  lunarNewYear: lanterns("orange", "gold"),
  obon: lanterns("gold", "snow"),
  midAutumn: lanterns("gold", "orange"),
  diwali: flames,
  hanukkah: { ...flames, hues: ["gold", "blue"] },
  tanabata: { shapes: ["wish", "star"], hues: ["gold", "blue", "rose", "green"], path: "fall" },
  eid: { shapes: ["star", "moon", "star"], hues: ["gold", "snow"], path: "glow" },
  halloween: { shapes: ["bat"], hues: ["violet", "orange"], path: "fly" },
  holi: { shapes: ["dot"], hues: ["rose", "gold", "green", "blue", "violet"], path: "rise" },
};

/** The one sign that sits on the wordmark, for every occasion. */
export const SIGNS: Record<EventId, Shape> = {
  newYear: "burst", lunarNewYear: "lantern", valentines: "heart", hinamatsuri: "flower", womenDay: "flower", whiteDay: "heart",
  stPatrick: "clover", holi: "dot", easter: "flower", eid: "moon", aprilFools: "feather", earthDay: "leaf", goldenWeek: "sun",
  childrensDay: "fish", musicDay: "note", tanabata: "star", friendshipDay: "heart", catDay: "paw", obon: "lantern", midAutumn: "moon",
  animeDay: "star", diwali: "flame", halloween: "bat", diaDeMuertos: "flower", thanksgiving: "leaf", hanukkah: "flame", nicholas: "flake",
  christmasEve: "flake", christmas: "flake", betweenYears: "flake", newYearsEve: "burst", birthday: "balloon",
};

/** How long the scene moves in all, and how much of that it takes to slow down. */
export const SCENE_MS = 60_000;
const SLOWING_MS = 8_000;

/** How fast the scene runs after `spent` ms of it: full speed, then ever slower, then still. */
export function sceneRate(spent: number): number {
  return Math.min(1, Math.max(0, (SCENE_MS - spent) / SLOWING_MS));
}

/** How far the scene has come after `spent` ms, which is less than `spent` once it slows. */
export function sceneTime(spent: number): number {
  const from = SCENE_MS - SLOWING_MS;
  if (spent <= from) return spent;
  const u = Math.min(1, (spent - from) / SLOWING_MS);
  return from + SLOWING_MS * (u - (u * u) / 2);
}

export interface Piece {
  shape: Shape;
  hue: Hue;
  size: number;
  /** One crossing of the page, or one breath of a light, in milliseconds. */
  cycle: number;
  /** Where in that cycle the piece starts, 0 to 1. */
  phase: number;
}

/** The scene's pieces, the same ones on every visit. */
export function pieces(scene: Scene, count: number): Piece[] {
  return Array.from({ length: count }, (_, i) => {
    const shape = scene.shapes[i % scene.shapes.length];
    const small = shape === "dot" || shape === "confetti";
    const slow = scene.path === "glow" ? 7_000 : 24_000;
    return {
      shape,
      hue: scene.hues[i % scene.hues.length],
      size: Math.round((small ? 10 : 18) + scatter(i, 21) * (small ? 8 : 20)),
      cycle: slow + scatter(i, 22) * slow * 0.7,
      phase: scatter(i, 23),
    };
  });
}

const TAU = Math.PI * 2;
/** How far past each edge a piece goes before it comes round again. */
const MARGIN = 60;

/** Piece `i` of `count` at `p` of its cycle on a page of this size; the end of a cycle is its beginning. */
export function placeAt(path: Path, i: number, count: number, p: number, width: number, height: number): { transform: string; opacity: number } {
  const s = (trait: number) => scatter(i, trait);
  const column = ((i + 0.5) / count) * width + (s(24) - 0.5) * 50;
  const sway = Math.sin(p * TAU * 2 + s(25) * TAU);
  const at = (x: number, y: number, turn: number, more = "") => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${turn.toFixed(1)}deg)${more}`;
  if (path === "glow") {
    const breath = 0.5 - Math.cos(p * TAU) / 2;
    return { transform: at(column, s(26) * (height - 40), 0, ` scale(${(0.8 + breath * 0.3).toFixed(3)})`), opacity: 0.55 + breath * 0.45 };
  }
  if (path === "fly") {
    const way = i % 2 ? p : 1 - p;
    const flap = 0.86 + Math.sin(p * TAU * 24) * 0.14;
    return { transform: at(-MARGIN + (width + 2 * MARGIN) * way, (0.06 + s(26) * 0.8) * height + sway * 26, sway * 8, ` scaleY(${flap.toFixed(3)})`), opacity: 1 };
  }
  const way = path === "rise" ? 1 - p : p;
  return { transform: at(column + sway * 22, -MARGIN + (height + 2 * MARGIN) * way, path === "rise" ? sway * 7 : (s(27) - 0.5) * 50 + sway * 24), opacity: 1 };
}

/** One whole cycle as keyframes; a bat's wings need far more of them than a flake does. */
export function cycleFrames(path: Path, i: number, count: number, width: number, height: number): Keyframe[] {
  const steps = path === "fly" ? 192 : 32;
  return Array.from({ length: steps + 1 }, (_, k) => placeAt(path, i, count, k / steps, width, height));
}

/** How much of the day's scene this session has seen, so leaving the Overview and coming back goes on rather than over. */
let seen = { day: "", ms: 0 };

export const sceneSpent = (day: string): number => (seen.day === day ? seen.ms : 0);
export function spendScene(day: string, ms: number): number {
  seen = { day, ms: Math.min(SCENE_MS, sceneSpent(day) + ms) };
  return seen.ms;
}
