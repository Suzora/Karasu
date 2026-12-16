// Copied from src/lib/inkLine.ts; the site keeps its own copy on purpose.
/** Where a segment stands in its track, in pixels. */
export interface Box {
  left: number;
  width: number;
}

/** The share of a segment its line covers at rest. */
const LINE_SHARE = 0.6;

/** The line under a segment, centred. */
export const lineOf = ({ left, width }: Box): Box => ({ left: left + (width * (1 - LINE_SHARE)) / 2, width: width * LINE_SHARE });

const px = ({ left, width }: Box) => ({ left: `${left}px`, width: `${width}px` });

/** The run from one segment to another: the ground drains into the line, the line flows across, the new ground fills. */
export function inkRun(from: Box, to: Box): { ground: Keyframe[]; line: Keyframe[] } {
  const drained = "inset(90% 8% 0 8% round 2px)";
  const gone = "inset(95% 8% 0 8% round 2px)";
  const full = "inset(0 0 0 0 round 6px)";
  const a = lineOf(from);
  const b = lineOf(to);
  const left = Math.min(a.left, b.left);
  const span = Math.max(a.left + a.width, b.left + b.width) - left;
  return {
    ground: [
      { ...px(from), clipPath: full, opacity: 1, offset: 0 },
      { ...px(from), clipPath: drained, opacity: 1, offset: 0.32 },
      { ...px(from), clipPath: gone, opacity: 0, offset: 0.4 },
      { ...px(to), clipPath: gone, opacity: 0, offset: 0.6 },
      { ...px(to), clipPath: drained, opacity: 1, offset: 0.66 },
      { ...px(to), clipPath: full, opacity: 1, offset: 1 },
    ],
    line: [
      { ...px(a), offset: 0 },
      { ...px(a), offset: 0.25 },
      // Stretched over both segments at the middle, so it flows rather than jumps.
      { ...px({ left, width: span }), offset: 0.5 },
      { ...px(b), offset: 0.75 },
      { ...px(b), offset: 1 },
    ],
  };
}
