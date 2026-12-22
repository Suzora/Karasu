import { useRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { useElementSize } from "./useElementSize";
import { useElementWidth } from "./useElementWidth";
import { useRowTier } from "./useRowTier";

/** A box drawn only once its data arrives must still be measured, and one drawn anew must be followed. */

const observers: { target: Element | null; fire: (width: number) => void }[] = [];

beforeEach(() => {
  observers.length = 0;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1300);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      row = { target: null as Element | null, fire: (width: number) => this.run([{ contentRect: { width, height: 200 } }]) };
      constructor(private run: (entries: unknown[]) => void) {
        observers.push(this.row);
      }
      observe(el: Element) {
        this.row.target = el;
      }
      disconnect() {
        this.row.target = null;
      }
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const watching = () => observers.filter((o) => o.target !== null);

const hooks: [string, (ref: RefObject<HTMLElement | null>) => string, string][] = [
  ["useElementWidth", (ref) => String(useElementWidth(ref)), "1300"],
  ["useElementSize", (ref) => Object.values(useElementSize(ref)).join("x"), "1300x200"],
  ["useRowTier", (ref) => useRowTier(ref, false), "full"],
];

describe.each(hooks)("%s", (_, useMeasured, measured) => {
  function Box({ drawn }: { drawn: string | null }) {
    const ref = useRef<HTMLDivElement>(null);
    const value = useMeasured(ref);
    return (
      <>
        <output>{value}</output>
        {drawn && <div key={drawn} ref={ref} data-testid="box" />}
      </>
    );
  }
  const value = () => screen.getByRole("status").textContent;

  it("measures a box that appears after the first render", () => {
    const { rerender } = render(<Box drawn={null} />);
    expect(watching()).toHaveLength(0);
    rerender(<Box drawn="a" />);
    expect(value()).toBe(measured);
    expect(watching()).toHaveLength(1);
  });

  it("follows the box drawn in place of another, and lets go of it at the end", () => {
    const { rerender, unmount } = render(<Box drawn="a" />);
    rerender(<Box drawn="b" />);
    expect(watching().map((o) => o.target)).toEqual([screen.getByTestId("box")]);
    act(() => watching()[0].fire(1400));
    expect(value()).toBe(measured.replace("1300", "1400"));
    unmount();
    expect(watching()).toHaveLength(0);
  });
});
