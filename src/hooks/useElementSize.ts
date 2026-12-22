import { useState, type RefObject } from "react";
import { useElementResize } from "./useElementResize";

/** The measured box of an element, 0 × 0 until measured; `useElementWidth` for callers that only need the width. */
export function useElementSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useElementResize(ref, (width, height) =>
    setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height })),
  );
  return size;
}
