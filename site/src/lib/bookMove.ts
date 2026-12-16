import { EASE, MOTION, animate, isNarrow } from "@/lib/motion";

/** The transform that lays `page` over `thumb`. */
function over(thumb: DOMRect, page: DOMRect): string {
  return `translate(${thumb.left - page.left}px, ${thumb.top - page.top}px) scale(${thumb.width / page.width}, ${thumb.height / page.height})`;
}

const onScreen = ({ top, bottom }: DOMRect) => bottom > 0 && top < innerHeight;

/** The thumbnail travels to the middle and opens there as a lid, or the same way back; null where nothing can play. */
export function moveBook(book: HTMLElement, lid: HTMLElement, thumb: Element | null, way: "open" | "close"): Animation | null {
  if (!thumb) return null;
  const from = thumb.getBoundingClientRect();
  if (!onScreen(from)) return null;
  const narrow = isNarrow();
  const opening = way === "open";
  const duration = (narrow ? MOTION.lidPhone : MOTION.lid) * (opening ? 1 : MOTION.lidBack);
  const timing: KeyframeAnimationOptions = { duration, easing: EASE.glide, fill: "both", direction: opening ? "normal" : "reverse" };
  const travel = animate(
    book,
    [{ transform: over(from, book.getBoundingClientRect()) }, { transform: "none", offset: 0.72 }, { transform: "none" }],
    timing,
  );
  const shut = { transform: "perspective(140rem) rotateY(0deg)", opacity: 1 };
  if (narrow) animate(lid, [shut, { ...shut, offset: 0.6 }, { ...shut, opacity: 0 }], timing);
  else {
    animate(
      lid,
      [shut, { ...shut, offset: 0.22 }, { transform: "perspective(140rem) rotateY(-128deg)", opacity: 1, offset: 0.86 }, { transform: "perspective(140rem) rotateY(-150deg)", opacity: 0 }],
      timing,
    );
  }
  return travel;
}
