import type { RefObject } from "react";
import { tierForWidth, type Tier } from "@/components/list/columns";
import { useElementWidth } from "./useElementWidth";

/** Which set of list columns fits the measured element width; a viewport breakpoint cannot see the sidebar or padding. */
export function useRowTier(
  ref: RefObject<HTMLElement | null>,
  manga: boolean,
  /** False for the text-only list, which fits more columns in the same width. */
  cover = true,
): Tier {
  const width = useElementWidth(ref);

  // Until measured, the narrow set: it fits everywhere, so the first frame can never overflow.
  return width === 0 ? "compact" : tierForWidth(width, manga, cover);
}
