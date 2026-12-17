import { describe, expect, it } from "vitest";
import { canInkText, graphemes, inkRuns, type InkGlyph } from "./typedInk";

const ids = () => {
  let n = 0;
  return () => ++n;
};
const text = (glyphs: InkGlyph[]) => glyphs.map((g) => g.text).join("");

describe("graphemes", () => {
  it("keeps a letter and its combining mark together", () => {
    expect(graphemes("n\u0303o")).toEqual(["n\u0303", "o"]);
  });

  it("keeps an emoji with its modifier whole", () => {
    expect(graphemes("a👍🏽")).toEqual(["a", "👍🏽"]);
  });
});

describe("inkRuns", () => {
  it("marks only the typed letter as new when one is appended", () => {
    const next = ids();
    const first = inkRuns([], "fr", next);
    const second = inkRuns(first, "fri", next);
    expect(text(second)).toBe("fri");
    expect(second.slice(0, 2).map((g) => g.id)).toEqual(first.map((g) => g.id));
    expect(second.filter((g) => g.fresh).map((g) => g.text)).toEqual(["i"]);
  });

  it("keeps the letters after an insertion as they were", () => {
    const next = ids();
    const before = inkRuns([], "frn", next);
    const after = inkRuns(before, "frien", next);
    expect(after.filter((g) => g.fresh).map((g) => g.text)).toEqual(["i", "e"]);
    expect(after[4].id).toBe(before[2].id);
  });

  it("marks nothing new when a letter is deleted", () => {
    const next = ids();
    const before = inkRuns([], "mob", next);
    const after = inkRuns(before, "mb", next);
    expect(text(after)).toBe("mb");
    expect(after.some((g) => g.fresh)).toBe(false);
  });

  it("marks every letter fresh on the first render", () => {
    expect(inkRuns([], "ab", ids()).every((g) => g.fresh)).toBe(true);
  });
});

describe("canInkText", () => {
  it("draws Latin, Cyrillic, Greek, kana, Han and Hangul", () => {
    for (const t of ["Frieren 2", "Фрирен", "Φ", "フリーレン", "葬送", "프리렌", "x-y: z!"]) expect(canInkText(t)).toBe(true);
  });

  it("leaves scripts that join or reorder their letters to the field", () => {
    for (const t of ["فريرن", "פרירן", "फ़्रीरेन", "ฟรีเรน"]) expect(canInkText(t)).toBe(false);
  });
});
