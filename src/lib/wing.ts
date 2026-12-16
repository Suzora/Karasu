/** The prototype's units per feather, its slope and reach; the page's height scales them all. */
const FEATHER = 60;
const REACH = 34;
const BASE_HEIGHT = 240;
const MAX_SCALE = 2.6;
const STEPS = 10;

type Point = [number, number];

/** The wing's trailing edge at offset `o`: one scalloped feather under another, each further right than the last. */
function edge(o: number, scale: number, height: number): Point[] {
  const points: Point[] = [];
  const feathers = Math.ceil(height / (FEATHER * scale)) + 1;
  for (let k = 0; k < feathers; k++) {
    for (let q = 0; q < STEPS; q++) {
      const u = q / (STEPS - 1);
      const y = k * FEATHER + u * (FEATHER - 1);
      const x = o + y * 0.5 - REACH * Math.sin(Math.PI * Math.pow(u, 2.2)) * (1 - 0.25 * u);
      points.push([x * scale, y * scale]);
    }
  }
  return points;
}

const polygon = (points: Point[]) => `polygon(${points.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(",")})`;

/** The clip paths a page change runs through: the new page behind the edge, and two bands of feathers ahead of it. */
export interface Wing {
  page: [string, string];
  soft: [string, string];
  full: [string, string];
}

export function wingPaths(width: number, height: number): Wing {
  const scale = Math.min(MAX_SCALE, height / BASE_HEIGHT);
  const from = width / scale + REACH + 16;
  const to = -(height / scale) * 0.5 - 44;
  // Closed far to the right of the page at both ends, so the same corners only move.
  const far = width * 3 + height;
  const page = (o: number) => {
    const line = edge(o, scale, height);
    return polygon([...line, [far, line[line.length - 1][1]], [far, 0]]);
  };
  const band = (o: number, lead: number) => polygon([...edge(o - lead, scale, height), ...edge(o, scale, height).reverse()]);
  return {
    page: [page(from), page(to)],
    soft: [band(from, 48), band(to, 48)],
    full: [band(from, 24), band(to, 24)],
  };
}
