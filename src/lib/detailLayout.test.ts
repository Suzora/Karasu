import { describe, expect, it } from "vitest";
import { detailSections, detailTabs, fitsSideColumn } from "./detailLayout";

/** Where each part of the detail page goes, so the page only draws the order this returns. */
describe("detailSections", () => {
  it("lays the phone out in the maintainer's order, one column", () => {
    expect(detailSections(true)).toEqual({
      side: [],
      main: ["description", "altTitles", "info", "tags", "trailer", "statuses", "scores", "tabs", "related", "recommended", "links"],
    });
  });

  it("keeps the progress, the facts and the links in the desktop's side column", () => {
    const { side, main } = detailSections(false);
    expect(side).toEqual(["info", "links"]);
    expect(main).toEqual(["description", "scores", "statuses", "related", "recommended", "tabs", "trailer", "altTitles", "tags"]);
  });

  it("draws every part exactly once on either shell", () => {
    for (const phone of [true, false]) {
      const { side, main } = detailSections(phone);
      const all = [...side, ...main];
      expect(new Set(all).size).toBe(all.length);
      expect(all).toHaveLength(11);
    }
  });

  it("orders the tabs as the maintainer did, and drops the episodes where a title has none", () => {
    expect(detailTabs({ episodes: true, friends: true })).toEqual(["episodes", "reviews", "cast", "friends", "trend", "forum"]);
    expect(detailTabs({ episodes: false, friends: true })).toEqual(["reviews", "cast", "friends", "trend", "forum"]);
  });

  it("leaves the friends out without an account, which has nobody to follow", () => {
    expect(detailTabs({ episodes: true, friends: false })).toEqual(["episodes", "reviews", "cast", "trend", "forum"]);
  });
});

describe("fitsSideColumn", () => {
  it("gives up the side column on a portrait tablet beside the open sidebar, and keeps it beside the collapsed one", () => {
    expect(fitsSideColumn(768 - 208)).toBe(false);
    expect(fitsSideColumn(768 - 56)).toBe(true);
    expect(fitsSideColumn(1232 - 208)).toBe(true);
  });

  it("keeps the desktop's columns while the page has no width yet", () => {
    expect(fitsSideColumn(0)).toBe(true);
  });
});
