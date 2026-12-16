import { EASE, MOTION, animate, packedDelay } from "@/lib/motion";

/** Marks a grid whose cards are being dealt, so a page arriving behind the wing leaves them alone. */
export const DEALT_ATTR = "data-dealt";
/** When a dealt card lies in its place, on the clock of `performance.now()`; its picture waits for that. */
const LANDS_ATTR = "data-lands";

/** The share of its way after which a card is as good as in its place. */
const LANDS_AT = 0.75;

/** The lists already dealt this session and when: a list is dealt once, however often its page is opened. */
const dealt = new Map<string, number>();

/** Whether `list` may still be dealt, or is being dealt and goes on as its empty cards give way to the titles. */
export function canDeal(list: string, now = performance.now()): boolean {
  const began = dealt.get(list);
  return began === undefined || now - began < MOTION.dealWindow;
}

/** Starts over, for tests. */
export const forgetDeals = (): void => dealt.clear();

/** How long a picture still has to wait for the card it lies on, in milliseconds. */
export function landingWait(el: Element, now = performance.now()): number {
  const at = Number(el.closest(`[${LANDS_ATTR}]`)?.getAttribute(LANDS_ATTR) ?? 0);
  return Math.max(0, Math.round(at - now));
}

/** Deals the cards from one pile in the middle of the page to where they stand, once per list. */
export function dealCards(list: string, grid: HTMLElement, cells: HTMLElement[], page: DOMRect): void {
  const now = performance.now();
  const began = dealt.get(list) ?? now;
  dealt.set(list, began);
  const seen = cells
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0 && box.top < page.bottom && box.bottom > page.top);
  // Each virtual row stacks on its own, so the first one has to lie on top as well.
  const rows = [...new Set(seen.map(({ el }) => el.parentElement))].filter((row) => row !== null);
  rows.forEach((row, i) => (row.style.zIndex = String(rows.length - i)));
  let last = 0;
  seen.forEach(({ el, box }, i) => {
    const x = page.left + page.width / 2 - box.width / 2 - box.left;
    const y = page.top + page.height * 0.62 - box.height / 2 - box.top;
    const delay = packedDelay(i, seen.length, MOTION.dealStep, MOTION.dealWindow) - (now - began);
    // A grid item takes a z-index as it is, which keeps the first card dealt on top of the pile.
    const zIndex = seen.length - i;
    const run = animate(
      el,
      [
        { translate: `${x}px ${y}px`, rotate: `${((i % 3) - 1) * 3}deg`, zIndex },
        { translate: `${x * 0.4}px ${y * 0.4 - 6}px`, rotate: `${i % 2 ? 5 : -5}deg`, zIndex, offset: 0.5 },
        { translate: "0 0", rotate: "0deg", zIndex },
      ],
      { duration: MOTION.deal, delay, easing: EASE.calm, fill: "backwards" },
    );
    if (!run) return;
    last = Math.max(last, delay + MOTION.deal);
    const lands = delay + MOTION.deal * LANDS_AT;
    el.setAttribute(LANDS_ATTR, String(now + lands));
    // What stands under the cover comes once the card lies, or the pile would be a smear of titles.
    for (const words of [...el.children].slice(1)) {
      animate(words, [{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.rise, delay: lands, easing: "linear", fill: "backwards" });
    }
  });
  if (last <= 0) return;
  grid.setAttribute(DEALT_ATTR, "");
  window.setTimeout(() => {
    grid.removeAttribute(DEALT_ATTR);
    seen.forEach(({ el }) => el.removeAttribute(LANDS_ATTR));
    rows.forEach((row) => (row.style.zIndex = ""));
  }, last);
}
