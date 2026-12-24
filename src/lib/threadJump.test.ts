import { describe, expect, it } from "vitest";
import {
  COMMENTS_PER_PAGE,
  pageAfterPosting,
  refreshPlan,
  PAGE_DEPTH_CAP,
  canJump,
  jumpTarget,
  missesNewest,
  newestId,
  maxReachablePage,
  parsePageInput,
  isCommentTarget,
  parseCommentParam,
} from "./threadJump";

describe("maxReachablePage", () => {
  /** The cap is on entries, measured against the live API, so a bigger page size buys no extra depth. */
  it("matches the boundary AniList actually enforces", () => {
    expect(maxReachablePage(10)).toBe(500);
    expect(maxReachablePage(50)).toBe(100);
    expect(maxReachablePage(25)).toBe(200);
    expect(maxReachablePage(10) * 10).toBe(PAGE_DEPTH_CAP);
  });

  /** Never zero, and never a crash on a nonsense page size. */
  it("floors at the first page", () => {
    for (const bad of [0, -5, NaN, Infinity]) {
      expect(maxReachablePage(bad)).toBe(1);
    }
    // A page size past the cap still leaves exactly one page to ask for.
    expect(maxReachablePage(PAGE_DEPTH_CAP * 2)).toBe(1);
  });
});

describe("jumpTarget", () => {
  it("goes to the real end when the end is reachable", () => {
    // A `lastPage` comfortably inside the cap, which is what most threads look like.
    expect(jumpTarget(70)).toEqual({ page: 70, reachable: true });
    expect(jumpTarget(500)).toEqual({ page: 500, reachable: true });
  });

  /** Landing silently on the deepest servable page of a capped thread is the failure `reachable: false` names. */
  it("stops at the cap and says so", () => {
    expect(jumpTarget(703)).toEqual({ page: 500, reachable: false });
    expect(jumpTarget(1706)).toEqual({ page: 500, reachable: false });
  });

  it("survives a malformed page count", () => {
    for (const bad of [0, -1, NaN]) {
      expect(jumpTarget(bad)).toEqual({ page: 1, reachable: true });
    }
    // Fractional never asks for a page that does not exist.
    expect(jumpTarget(70.9).page).toBe(70);
  });

  it("respects a different page size", () => {
    expect(jumpTarget(150, 50)).toEqual({ page: 100, reachable: false });
    expect(jumpTarget(90, 50)).toEqual({ page: 90, reachable: true });
  });
});

describe("canJump", () => {
  /** On a one-page thread the newest reply is already on screen. */
  it("is not offered when there is nowhere to go", () => {
    expect(canJump(1)).toBe(false);
    expect(canJump(0)).toBe(false);
    expect(canJump(null)).toBe(false);
    expect(canJump(undefined)).toBe(false);
  });

  it("is offered as soon as there is a second page", () => {
    expect(canJump(2)).toBe(true);
    expect(canJump(703)).toBe(true);
  });
});

describe("the page size the query actually uses", () => {
  /** If `THREAD_COMMENTS_QUERY` ever changes `perPage`, the reachable depth moves and this constant has to follow. */
  it("is the one the cap arithmetic assumes", () => {
    expect(COMMENTS_PER_PAGE).toBe(10);
  });
});

describe("the page box's ceiling", () => {
  /** The box caps at what AniList will serve, not at `lastPage`, or it offers a press that answers HTTP 400. */
  it("is the reachable page, not the reported one", () => {
    expect(jumpTarget(703).page).toBe(500);
    expect(jumpTarget(703).page).toBeLessThan(703);
    // And on an ordinary thread the two agree, so nothing is taken away.
    expect(jumpTarget(70).page).toBe(70);
  });
});

describe("refreshPlan", () => {
  /** `refetch()` ignores `enabled`, so refreshing the off-screen view spends budget and disables controls for nothing. */
  it("re-reads only the view on screen", () => {
    expect(refreshPlan(null)).toBe("paged");
    expect(refreshPlan("newest")).toBe("jump");
    expect(refreshPlan(70)).toBe("jump");
    // A reply posted from the comment landing re-reads the tree, never the paged cache it is not looking at.
    expect(refreshPlan({ comment: 5 })).toBe("jump");
  });
});

describe("isCommentTarget", () => {
  it("recognises only the comment flavour", () => {
    expect(isCommentTarget({ comment: 5 })).toBe(true);
    expect(isCommentTarget(null)).toBe(false);
    expect(isCommentTarget("newest")).toBe(false);
    expect(isCommentTarget(70)).toBe(false);
  });
});

describe("parseCommentParam", () => {
  it("accepts only digits of at least one", () => {
    expect(parseCommentParam("123")).toBe(123);
    expect(parseCommentParam("007")).toBe(7);
    // Validity past the shape is AniList's to judge; the empty-tree fallback answers for ids that do not exist.
    expect(parseCommentParam("99999999999")).toBe(99999999999);
  });

  it("refuses everything that is not a comment id", () => {
    for (const bad of [null, "", "  ", "abc", "NaN", "1e3", "1.5", "-4", "0"]) {
      expect(parseCommentParam(bad), String(bad)).toBeNull();
    }
  });
});

describe("pageAfterPosting", () => {
  /** Comments are oldest-first and unreorderable, so a new one lands on the last page. */
  it("points at the last page, not the first", () => {
    expect(pageAfterPosting(1)).toBe(1);
    expect(pageAfterPosting(70)).toBe(70);
  });

  /** Past the cap no page request reaches the comment, and null lets the caller say so instead of landing elsewhere. */
  it("admits when the end is unreachable", () => {
    expect(pageAfterPosting(703)).toBeNull();
    expect(pageAfterPosting(1706)).toBeNull();
  });
});

describe("missesNewest", () => {
  const page = [{ id: 90, childComments: [{ id: 91, childComments: null }] }, { id: 80, childComments: [{ id: 95 }] }, { id: 70 }];

  /** AniList sorts the top-level comments alone, so a reply under an old one is on no page that starts at the newest. */
  it("asks for the reply's own conversation only when the page cannot hold it", () => {
    expect(missesNewest(page, 96)).toBe(true);
    expect(missesNewest(page, 95)).toBe(false);
    expect(missesNewest(page, 91)).toBe(false);
  });

  it("asks for nothing when no reply is named, or a newer one is on screen already", () => {
    expect(missesNewest(page, null)).toBe(false);
    expect(missesNewest(page, undefined)).toBe(false);
    expect(missesNewest(page, 12)).toBe(false);
  });

  it("reads an untyped tree without tripping over it", () => {
    expect(newestId([null, "x", { id: "7" }, { id: 3, childComments: { "0": { id: 9 } } }])).toBe(3);
    expect(newestId(undefined)).toBe(0);
  });
});

describe("parsePageInput", () => {
  /** The bug this exists for: Number("") is 0, and 0 is finite. */
  it("treats an empty box as no instruction", () => {
    expect(parsePageInput("", 500)).toBeNull();
    expect(parsePageInput("   ", 500)).toBeNull();
  });

  it("refuses anything that is not a page", () => {
    expect(parsePageInput("abc", 500)).toBeNull();
    expect(parsePageInput("NaN", 500)).toBeNull();
    expect(parsePageInput("Infinity", 500)).toBeNull();
  });

  it("clamps into what AniList will actually serve", () => {
    expect(parsePageInput("1", 500)).toBe(1);
    expect(parsePageInput("42", 500)).toBe(42);
    expect(parsePageInput("0", 500)).toBe(1);
    expect(parsePageInput("-7", 500)).toBe(1);
    expect(parsePageInput("9999", 500)).toBe(500);
    expect(parsePageInput("12.8", 500)).toBe(12);
  });
});
