import { describe, expect, it } from "vitest";
import { bookStart, canOpen, isInside, type Rect } from "./bookMove";

const page: Rect = { x: 200, y: 40, width: 1000, height: 760 };
const cover: Rect = { x: 240, y: 340, width: 272, height: 408 };
const card: Rect = { x: 600, y: 120, width: 136, height: 204 };

const numbers = (s: string) => [...s.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));

describe("a title opening like a book", () => {
  it("lays the page's own cover exactly over the card", () => {
    const start = bookStart(card, cover, page);
    const [tx, ty, s] = numbers(start.page.transform);
    expect(page.x + tx + s * (cover.x - page.x)).toBeCloseTo(card.x, 1);
    expect(page.y + ty + s * (cover.y - page.y)).toBeCloseTo(card.y, 1);
    expect(s * cover.width).toBeCloseTo(card.width, 1);
  });

  it("lays the lid on the same spot, so the two start and travel as one", () => {
    const start = bookStart(card, cover, page);
    const [lx, ly] = numbers(start.lid.translate);
    expect(lx + start.scale * cover.x).toBeCloseTo(card.x, 1);
    expect(ly + start.scale * cover.y).toBeCloseTo(card.y, 1);
  });

  it("shows nothing of the page but the cover at first", () => {
    const [top, right, bottom, left] = numbers(bookStart(card, cover, page).page.clip);
    expect([top, right, bottom, left]).toEqual([300, 688, 52, 40]);
  });

  it("opens covers, and neither a wide still nor a picture without a size", () => {
    expect(canOpen(card, cover)).toBe(true);
    expect(canOpen({ ...card, height: 181 }, cover)).toBe(true);
    expect(canOpen({ ...card, height: 76 }, cover)).toBe(false);
    expect(canOpen({ ...card, width: 0 }, cover)).toBe(false);
  });

  it("knows a cover scrolled out of the page", () => {
    expect(isInside(card, page)).toBe(true);
    expect(isInside({ ...card, y: -400 }, page)).toBe(false);
  });
});
