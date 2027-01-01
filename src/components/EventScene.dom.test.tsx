import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { SCENE_MS, sceneSpent } from "@/lib/eventScene";
import { useBirthday } from "@/stores/birthday";
import { useEventEffects } from "@/stores/eventEffects";

vi.mock("@/hooks/useElementSize", () => ({ useElementSize: () => ({ width: 1000, height: 700 }) }));

import EventMark from "./shell/EventMark";
import EventScene from "./EventScene";

const runs: { playbackRate: number; currentTime: number; pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> }[] = [];
const layer = () => document.querySelector("[data-event-scene]");
let day = 0;

beforeEach(() => {
  runs.length = 0;
  vi.useFakeTimers();
  // A year of its own per test, since a day's minute is spent for the whole session.
  vi.setSystemTime(new Date(2027 + day++, 9, 31, 15));
  useEventEffects.setState({ on: true });
  useBirthday.setState({ birthday: null });
  Element.prototype.animate = vi.fn(() => {
    const run = { playbackRate: 1, currentTime: 0, pause: vi.fn(), play: vi.fn(), cancel: vi.fn() };
    runs.push(run);
    return run as unknown as Animation;
  });
});

afterEach(() => {
  vi.useRealTimers();
  delete (Element.prototype as Partial<Element>).animate;
  delete document.documentElement.dataset.reduceMotion;
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("EventScene", () => {
  it("draws the day's pieces out of the way of the pointer and of a screen reader", () => {
    renderWithProviders(<EventScene />);
    expect(layer()).toHaveAttribute("data-event-scene", "halloween");
    expect(layer()).toHaveAttribute("aria-hidden", "true");
    expect(layer()).toHaveClass("pointer-events-none", "event-veil");
    expect(layer()!.children).toHaveLength(24);
    expect(runs).toHaveLength(24);
  });

  it("slows down and rests after a minute, and stays at rest on the next visit", async () => {
    const { unmount } = renderWithProviders(<EventScene />);
    await pass(30_000);
    expect(runs[0].playbackRate).toBe(1);
    await pass(26_000);
    expect(runs[0].playbackRate).toBeLessThan(1);
    expect(runs[0].pause).not.toHaveBeenCalled();
    expect(layer()).not.toHaveAttribute("data-resting");
    await pass(5_000);
    expect(layer()).toHaveAttribute("data-resting");
    expect(runs[0].pause).toHaveBeenCalledTimes(1);
    unmount();
    runs.length = 0;
    renderWithProviders(<EventScene />);
    expect(layer()!.children).toHaveLength(24);
    expect(layer()).toHaveAttribute("data-resting");
    expect(runs).toHaveLength(0);
  });

  it("goes on where it was after another page, instead of starting over", async () => {
    const { unmount } = renderWithProviders(<EventScene />);
    await pass(20_000);
    unmount();
    await pass(60_000);
    const first = runs[0].currentTime;
    runs.length = 0;
    renderWithProviders(<EventScene />);
    expect(runs[0].currentTime - first).toBeCloseTo(20_000, -3);
  });

  it("spends nothing of the minute while the window is hidden", async () => {
    renderWithProviders(<EventScene />);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await pass(SCENE_MS * 2);
    expect(runs[0].pause).toHaveBeenCalledTimes(1);
    const d = new Date();
    expect(sceneSpent(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`)).toBeLessThan(1_000);
    hidden.mockRestore();
    await pass(500);
    expect(runs[0].play).toHaveBeenCalled();
  });

  it("stands still under reduced motion, with the same pieces", () => {
    document.documentElement.dataset.reduceMotion = "";
    renderWithProviders(<EventScene />);
    expect(layer()!.children).toHaveLength(24);
    expect(layer()).toHaveAttribute("data-resting");
    expect(runs).toHaveLength(0);
  });

  it("is gone with its switch, on an ordinary day and where the occasion has only a sign", () => {
    useEventEffects.setState({ on: false });
    const { unmount } = renderWithProviders(<EventScene />);
    expect(layer()).toBeNull();
    unmount();
    useEventEffects.setState({ on: true });
    for (const date of [new Date(2031, 5, 17), new Date(2031, 7, 8)]) {
      vi.setSystemTime(date);
      const { unmount: leave } = renderWithProviders(<EventScene />);
      expect(layer()).toBeNull();
      leave();
    }
  });
});

describe("EventMark", () => {
  it("names the occasion, and changes with the day while the window stays open", async () => {
    vi.setSystemTime(new Date(2031, 11, 30, 23, 50));
    renderWithProviders(<EventMark />);
    expect(screen.getByRole("img", { name: "events.betweenYears" })).toHaveAttribute("data-tauri-drag-region");
    await pass(11 * 60_000);
    expect(screen.getByRole("img", { name: "events.newYearsEve" })).toBeInTheDocument();
  });

  it("is gone with the switch", () => {
    useEventEffects.setState({ on: false });
    renderWithProviders(<EventMark />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
