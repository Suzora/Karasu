import { useState, type RefObject } from "react";
import { useElementResize } from "./useElementResize";

/** The measured width of an element, 0 until measured; a viewport breakpoint cannot see the sidebar or padding. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useElementResize(ref, setWidth);
  return width;
}
