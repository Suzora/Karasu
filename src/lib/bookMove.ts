/** A box on screen, in pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How a title's page and its cover stand while the cover is still the card's: laid over it, shrunk to its size. */
export interface BookStart {
  scale: number;
  /** The page's own transform and the clip that leaves nothing of it but its cover. */
  page: { transform: string; clip: string };
  /** The lid's, whose box is placed on the detail page's cover in window coordinates. */
  lid: { translate: string; scale: string };
}

/** How far two covers' shapes may differ before one can no longer become the other. */
const MAX_SHAPE_GAP = 0.2;

/** Whether a card's picture can open as the page's cover: both are covers, and neither is empty. */
export function canOpen(card: Rect, cover: Rect): boolean {
  if (card.width < 1 || card.height < 1 || cover.width < 1 || cover.height < 1) return false;
  return Math.abs(card.width / card.height / (cover.width / cover.height) - 1) <= MAX_SHAPE_GAP;
}

/** Whether any of a box shows inside another, so a cover scrolled out of sight does not fly in from nowhere. */
export function isInside(box: Rect, frame: Rect): boolean {
  return box.x < frame.x + frame.width && box.x + box.width > frame.x && box.y < frame.y + frame.height && box.y + box.height > frame.y;
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/** One scale and one shift carry the page and the lid together, so neither can drift from the other on the way. */
export function bookStart(card: Rect, cover: Rect, page: Rect): BookStart {
  const scale = card.width / cover.width;
  const left = cover.x - page.x;
  const top = cover.y - page.y;
  const right = page.width - left - cover.width;
  const bottom = page.height - top - cover.height;
  return {
    scale,
    page: {
      transform: `translate(${px(card.x - page.x - scale * left)}, ${px(card.y - page.y - scale * top)}) scale(${scale})`,
      clip: `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)} round 10px)`,
    },
    lid: { translate: `${px(card.x - scale * cover.x)} ${px(card.y - scale * cover.y)}`, scale: `${scale}` },
  };
}
