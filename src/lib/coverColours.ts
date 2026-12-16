/** Too dark, too pale or too grey to read as a feather. */
const MIN_LIGHT = 120;
const MAX_LIGHT = 238;
const MIN_SPREAD = 38;
/** Two colours closer than this are the same feather twice. */
const MIN_DISTANCE = 70;

type Rgb = [number, number, number];

const far = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) >= MIN_DISTANCE;

/** The cover's strongest colours from its RGBA pixels, at most `count` and none twice; empty for a grey picture. */
export function pickColours(pixels: ArrayLike<number>, count = 3): string[] {
  const buckets = new Map<number, { sum: Rgb; n: number; weight: number }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const high = Math.max(...rgb);
    const spread = high - Math.min(...rgb);
    if (pixels[i + 3] < 128 || high < MIN_LIGHT || Math.min(...rgb) > MAX_LIGHT || spread < MIN_SPREAD) continue;
    const id = ((rgb[0] >> 5) << 6) | ((rgb[1] >> 5) << 3) | (rgb[2] >> 5);
    const bucket = buckets.get(id) ?? { sum: [0, 0, 0] as Rgb, n: 0, weight: 0 };
    rgb.forEach((v, c) => (bucket.sum[c] += v));
    bucket.n += 1;
    bucket.weight += spread;
    buckets.set(id, bucket);
  }
  const chosen: Rgb[] = [];
  for (const { sum, n } of [...buckets.values()].sort((a, b) => b.weight - a.weight)) {
    const rgb = sum.map((v) => Math.round(v / n)) as Rgb;
    if (chosen.every((other) => far(rgb, other))) chosen.push(rgb);
    if (chosen.length === count) break;
  }
  return chosen.map((rgb) => `rgb(${rgb.join(" ")})`);
}

const SAMPLE_W = 24;
const SAMPLE_H = 34;

/** A cover's own colours, or none where it cannot be read; never throws, since feathers fall without them too. */
export async function coverColours(src: string | null): Promise<string[]> {
  if (!src) return [];
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_W;
    canvas.height = SAMPLE_H;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return [];
    context.drawImage(image, 0, 0, SAMPLE_W, SAMPLE_H);
    return pickColours(context.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data);
  } catch {
    return [];
  }
}
