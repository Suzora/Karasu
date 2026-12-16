import { useLayoutEffect, type RefObject } from "react";
import { DEALT_ATTR, canDeal, dealCards } from "@/lib/deal";
import { prefersReducedMotion } from "@/lib/motion";

/** Deals a grid's cards when its list first shows on the desktop; `cells` reads them once the grid has laid them out. */
export function useDeal(
  grid: RefObject<HTMLElement | null>,
  list: string | null,
  ready: boolean,
  cells: (grid: HTMLElement) => HTMLElement[],
): void {
  useLayoutEffect(() => {
    const el = grid.current;
    const page = document.getElementById("main");
    if (!el || !page || !list || !ready || el.dataset.dealtAs === list) return;
    if (cells(el).length === 0) return;
    // This grid's one chance, taken or not: a list that was dealt before just stands here.
    el.dataset.dealtAs = list;
    if (!canDeal(list) || prefersReducedMotion()) return;
    // The covers' width is written after this commit and re-flows the grid, so the cards are read once it has settled.
    el.style.visibility = "hidden";
    el.setAttribute(DEALT_ATTR, "");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el.style.visibility = "";
        el.removeAttribute(DEALT_ATTR);
        if (el.isConnected) dealCards(list, el, cells(el), page.getBoundingClientRect());
      }),
    );
  });
}
