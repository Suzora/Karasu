import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canDeal, dealCards, DEALT_ATTR, forgetDeals, landingWait } from "./deal";

const run = vi.fn(() => ({}) as Animation);
const page = { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 } as DOMRect;

function cards(count: number) {
  const grid = document.createElement("div");
  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    const top = Math.floor(i / 4) * 300;
    el.getBoundingClientRect = () => ({ left: (i % 4) * 200, top, bottom: top + 280, width: 180, height: 280 }) as DOMRect;
    grid.append(el);
  }
  return { grid, cells: [...grid.children] as HTMLElement[] };
}

beforeEach(() => {
  forgetDeals();
  run.mockClear();
  Element.prototype.animate = run as unknown as Element["animate"];
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, "animate");
});

/** A list that loads is dealt from a pile, once, and its pictures wait for their cards to land. */
describe("dealCards", () => {
  it("deals only the cards on screen, and lets go of them when the last one lies", () => {
    vi.useFakeTimers();
    const { grid, cells } = cards(16);
    dealCards("ANIME", grid, cells, page);
    expect(run).toHaveBeenCalledTimes(12);
    expect(grid).toHaveAttribute(DEALT_ATTR);
    expect(landingWait(cells[11])).toBeGreaterThan(landingWait(cells[0]));
    vi.advanceTimersByTime(2000);
    expect(grid).not.toHaveAttribute(DEALT_ATTR);
    expect(landingWait(cells[11])).toBe(0);
  });

  it("goes on where it was when the titles replace the empty cards, and is over for good after that", () => {
    vi.useFakeTimers();
    const first = cards(4);
    dealCards("ANIME", first.grid, first.cells, page);
    vi.advanceTimersByTime(100);
    expect(canDeal("ANIME")).toBe(true);
    const second = cards(4);
    dealCards("ANIME", second.grid, second.cells, page);
    const options = run.mock.lastCall as unknown as [unknown, KeyframeAnimationOptions];
    expect(options[1].delay).toBe(3 * 75 - 100);
    vi.advanceTimersByTime(1000);
    expect(canDeal("ANIME")).toBe(false);
    expect(canDeal("MANGA")).toBe(true);
  });
});
