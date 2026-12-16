import { describe, expect, it } from "vitest";
import {
  motionDuration,
  packedDelay,
  reducedMotion,
  seriesDelay,
  staggerDelay,
  waveDelay,
  SERIES_WINDOW_MS,
  STAGGER_CYCLE,
  STAGGER_STEP_MS,
} from "./motion";

describe("reducedMotion", () => {
  it("is off only when neither source asks for it", () => {
    expect(reducedMotion(false, false)).toBe(false);
  });

  it("follows the app's toggle", () => {
    expect(reducedMotion(true, false)).toBe(true);
  });

  /** The toggle only ever adds: a user cannot opt back into motion the OS asked to suppress. */
  it("follows the OS even with the toggle off", () => {
    expect(reducedMotion(false, true)).toBe(true);
  });
});

describe("motionDuration", () => {
  it("passes the duration through normally", () => {
    expect(motionDuration(280, false)).toBe(280);
  });

  /** A duration held in JS is invisible to the CSS `!important` rules, so it must collapse here. */
  it("collapses to zero under reduced motion", () => {
    expect(motionDuration(280, true)).toBe(0);
  });
});

describe("staggerDelay", () => {
  it("steps through the cycle and wraps", () => {
    expect(staggerDelay(0, false)).toBe(0);
    expect(staggerDelay(1, false)).toBe(STAGGER_STEP_MS);
    expect(staggerDelay(STAGGER_CYCLE, false)).toBe(0);
    expect(staggerDelay(STAGGER_CYCLE + 2, false)).toBe(2 * STAGGER_STEP_MS);
  });

  /** The wrap is what stops a long list from waiting seconds for its turn. */
  it("never exceeds one cycle", () => {
    for (let i = 0; i < 200; i++) {
      expect(staggerDelay(i, false)).toBeLessThan(
        STAGGER_CYCLE * STAGGER_STEP_MS,
      );
    }
  });

  /** A stagger whose duration is zeroed but whose delay is not becomes a staggered wait. */
  it("is flat under reduced motion", () => {
    expect(staggerDelay(3, true)).toBe(0);
    expect(staggerDelay(97, true)).toBe(0);
  });
});

describe("seriesDelay", () => {
  it("keeps the house rhythm for a short series", () => {
    expect(seriesDelay(0, 6, false)).toBe(0);
    expect(seriesDelay(1, 6, false)).toBe(STAGGER_STEP_MS);
    expect(seriesDelay(5, 6, false)).toBe(5 * STAGGER_STEP_MS);
  });

  /** A chart is one shape arriving, so the delay must never return to zero partway like `staggerDelay`. */
  it("never restarts, however long the series", () => {
    for (const count of [7, 14, 40, 200]) {
      let previous = -1;
      for (let i = 0; i < count; i++) {
        const delay = seriesDelay(i, count, false);
        expect(delay).toBeGreaterThanOrEqual(previous);
        previous = delay;
      }
    }
  });

  /** Compressed rather than unbounded, so a big treemap still lands promptly. */
  it("fits the series into the window", () => {
    for (const count of [7, 14, 40, 200]) {
      expect(seriesDelay(count - 1, count, false)).toBeLessThanOrEqual(
        SERIES_WINDOW_MS,
      );
    }
  });

  it("is flat under reduced motion", () => {
    expect(seriesDelay(9, 14, true)).toBe(0);
  });

  it("treats a single-item series as immediate", () => {
    expect(seriesDelay(0, 1, false)).toBe(0);
  });
});

describe("the scenes' delays", () => {
  it("gives a short row its full step and closes a long one up to the same window", () => {
    expect(waveDelay(3, 12)).toBe(96);
    expect(waveDelay(12, 12)).toBe(384);
    expect(waveDelay(100, 100)).toBe(384);
    expect(waveDelay(0, 0)).toBe(0);
  });

  it("starts the last of a packed run inside the window", () => {
    expect(packedDelay(2, 4, 75, 900)).toBe(150);
    expect(packedDelay(29, 30, 75, 900)).toBe(900);
    expect(packedDelay(0, 1, 75, 900)).toBe(0);
  });
});
