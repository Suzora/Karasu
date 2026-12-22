import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isStep, writeBurst } from "./writeBurst";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("writeBurst", () => {
  it("sends a run of steps once, with the last count, after the pause", () => {
    const send = vi.fn();
    const burst = writeBurst<{ progress?: number }>(send, 500);
    for (let n = 1; n <= 10; n++) {
      burst.later({ progress: n });
      vi.advanceTimersByTime(200);
    }
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ progress: 10 });
  });

  it("takes pending steps along with another write, which wins on a shared key", () => {
    const send = vi.fn();
    const burst = writeBurst<{ progress?: number; status?: string }>(send, 500);
    burst.later({ progress: 5 });
    burst.now({ status: "COMPLETED", progress: 13 });
    expect(send).toHaveBeenCalledWith({ status: "COMPLETED", progress: 13 });
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends a pending step on flush, and nothing when none is pending", () => {
    const send = vi.fn();
    const burst = writeBurst<{ progress?: number }>(send, 500);
    burst.flush();
    burst.later({ progress: 4 });
    burst.flush();
    burst.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ progress: 4 });
  });

  it("names the patch still waiting until it is sent", () => {
    const burst = writeBurst<{ progress?: number }>(vi.fn(), 500);
    expect(burst.pending()).toBeNull();
    burst.later({ progress: 4 });
    expect(burst.pending()).toEqual({ progress: 4 });
    vi.advanceTimersByTime(500);
    expect(burst.pending()).toBeNull();
  });

  /** A field unmounting after the removal still commits what was typed, so the drop has to be final. */
  it("sends nothing after a drop, neither what was pending nor what comes later", () => {
    const send = vi.fn();
    const burst = writeBurst<{ progress?: number }>(send, 500);
    burst.later({ progress: 4 });
    burst.drop();
    burst.later({ progress: 5 });
    burst.now({ progress: 6 });
    burst.flush();
    vi.advanceTimersByTime(1000);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("isStep", () => {
  it("holds back counts alone, never a patch that also moves something else", () => {
    expect(isStep({ progress: 3 })).toBe(true);
    expect(isStep({ progress: 3, progressVolumes: 1 })).toBe(true);
    expect(isStep({ progress: 13, status: "COMPLETED" })).toBe(false);
    expect(isStep({ score: 7 })).toBe(false);
    expect(isStep({})).toBe(false);
  });
});
