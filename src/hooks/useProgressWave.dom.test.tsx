import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useProgressWave } from "./useProgressWave";

const classes = (mark: (i: number) => { className?: string }, n: number) => Array.from({ length: n }, (_, i) => mark(i).className);

/** A row of marks answering a +1. */
describe("useProgressWave", () => {
  it("stays still on mount and when the count goes down", () => {
    const { result, rerender } = renderHook(({ done }) => useProgressWave(done, 6), { initialProps: { done: 3 } });
    expect(classes(result.current, 4)).toEqual([undefined, undefined, undefined, undefined]);
    rerender({ done: 2 });
    expect(classes(result.current, 4)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("runs through the marks already seen and fills the new one after them", () => {
    const { result, rerender } = renderHook(({ done }) => useProgressWave(done, 6), { initialProps: { done: 2 } });
    rerender({ done: 3 });
    expect(classes(result.current, 4)).toEqual(["mark-wave", "mark-wave", "mark-fill", undefined]);
    const key = result.current(0).key;
    rerender({ done: 4 });
    expect(result.current(0).key).not.toBe(key);
  });

  it("turns the row gold on the last episode", () => {
    const { result, rerender } = renderHook(({ done }) => useProgressWave(done, 3), { initialProps: { done: 2 } });
    rerender({ done: 3 });
    expect(classes(result.current, 3)).toEqual(["mark-gild", "mark-gild", "mark-gild"]);
  });
});
