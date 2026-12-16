import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { RollingCount } from "./rolling-count";
import { MOTION } from "@/lib/motion";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-reduce-motion");
});

/** The progress figure rolling on after a +1. */
describe("RollingCount", () => {
  it("is plain text until the number moves, and again once it has", () => {
    const { container, rerender } = render(<RollingCount value={7} />);
    expect(container.innerHTML).toBe("7");
    rerender(<RollingCount value={8} />);
    expect(container.querySelector("[aria-hidden]")).toHaveAttribute("data-from", "7");
    expect(container).toHaveTextContent(/^8$/);
    act(() => void vi.advanceTimersByTime(MOTION.roll));
    expect(container.innerHTML).toBe("8");
  });

  it("changes at once under reduced motion", () => {
    document.documentElement.setAttribute("data-reduce-motion", "");
    const { container, rerender } = render(<RollingCount value={7} />);
    rerender(<RollingCount value={8} />);
    expect(container.innerHTML).toBe("8");
  });
});
