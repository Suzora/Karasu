import { describe, expect, it } from "vitest";
import { SEARCH_DEFAULTS, activeFilters, countRange, parseSearchView, writeSearchView, yearThumbs, yearVariables, yearsOfThumbs, type SearchView } from "./searchView";

const view = (patch: Partial<SearchView>): SearchView => ({ ...SEARCH_DEFAULTS, ...patch });

describe("search view in the URL", () => {
  it("writes nothing for a fresh search, so the page keeps a bare URL", () => {
    expect(writeSearchView(new URLSearchParams(), SEARCH_DEFAULTS).toString()).toBe("");
  });

  it("brings back every part of a search it wrote", () => {
    const v = view({
      scope: "MANGA",
      term: "frieren",
      genre: { include: ["Drama", "Slice of Life"], exclude: ["Horror"] },
      tag: { include: ["Iyashikei"], exclude: [] },
      year: "2023",
      format: ["MANGA", "NOVEL"],
      status: "FINISHED",
      source: "LIGHT_NOVEL",
      country: "JP",
      service: ["42", "7"],
      score: "80",
      tagRank: "60",
      min: "10",
      max: "40",
      unlisted: true,
      sort: "SCORE_DESC",
    });
    expect(parseSearchView(writeSearchView(new URLSearchParams(), v))).toEqual(v);
  });

  it("keeps a genre or tag name with a comma whole", () => {
    const v = view({ tag: { include: ["Boys, Love"], exclude: ["A, B"] } });
    expect(parseSearchView(writeSearchView(new URLSearchParams(), v)).tag).toEqual(v.tag);
  });

  it("leaves the params it does not own alone", () => {
    const out = writeSearchView(new URLSearchParams("other=1&q=old"), view({ term: "new" }));
    expect(out.get("other")).toBe("1");
    expect(out.get("q")).toBe("new");
  });

  describe("writing a view again", () => {
    const steps: [string, Partial<SearchView>[]][] = [
      ["a term, then a genre, then a status", [{ term: "Frieren" }, { genre: { include: ["Fantasy"], exclude: [] } }, { status: "FINISHED" }]],
      ["a genre, then a sort", [{ genre: { include: ["Fantasy"], exclude: ["Horror"] } }, { sort: "SCORE_DESC" }]],
      ["a tag, then a year", [{ tag: { include: ["Iyashikei"], exclude: [] } }, { year: "2023" }]],
      ["a genre and a tag, then every single value", [
        { genre: { include: ["Drama"], exclude: [] } },
        { tag: { include: ["Time Skip"], exclude: ["Gore"] } },
        { scope: "MANGA", term: "x", format: ["NOVEL"], service: ["9"], score: "70", tagRank: "80", min: "3", unlisted: true, status: "FINISHED", source: "LIGHT_NOVEL", country: "JP", year: "2020", sort: "POPULARITY_DESC" },
      ]],
    ];

    it.each(steps)("is a fixpoint after %s", (_name, patches) => {
      let params = new URLSearchParams("other=1");
      let v = SEARCH_DEFAULTS;
      for (const patch of patches) {
        v = view({ ...v, ...patch });
        params = writeSearchView(params, v);
        expect(writeSearchView(params, v).toString()).toBe(params.toString());
        expect(parseSearchView(params)).toEqual(v);
      }
    });

    it("puts the keys it owns in one order whatever order they were picked in, behind the ones it does not", () => {
      const v = view({ term: "a", genre: { include: ["Drama"], exclude: [] }, status: "FINISHED" });
      const out = writeSearchView(new URLSearchParams("status=RELEASING&other=1&genre=Old&q=old"), v);
      expect(out.toString()).toBe("other=1&q=a&genre=Drama&status=FINISHED");
    });
  });

  it("drops each value a stale or hand-edited URL gets wrong, keeping the rest", () => {
    const v = parseSearchView(
      new URLSearchParams("scope=PLANETS&q=%20x%20&year=20x3&season=MONSOON&format=NOVEL&status=SOON&source=a-b&country=US&sort=RANDOM"),
    );
    expect(v).toEqual(view({ term: "x" }));
  });

  it("brings back the order and the medium of the reviews, and reads neither for another scope", () => {
    const v = view({ scope: "REVIEWS", helpful: true, medium: "MANGA" });
    const written = writeSearchView(new URLSearchParams(), v);
    expect(written.toString()).toBe("scope=REVIEWS&order=helpful&medium=MANGA");
    expect(parseSearchView(written)).toEqual(v);
    expect(parseSearchView(new URLSearchParams("scope=REVIEWS&order=x&medium=NOVEL"))).toEqual(view({ scope: "REVIEWS" }));
    expect(parseSearchView(new URLSearchParams("scope=MANGA&order=helpful&medium=ANIME"))).toEqual(view({ scope: "MANGA" }));
  });

  it("brings back a people list, and reads one for characters and staff alone", () => {
    const v = view({ scope: "STAFF", browse: "birthdays" });
    expect(parseSearchView(writeSearchView(new URLSearchParams(), v))).toEqual(v);
    expect(parseSearchView(new URLSearchParams("scope=CHARACTERS&browse=favourites")).browse).toBe("favourites");
    expect(parseSearchView(new URLSearchParams("scope=ANIME&browse=birthdays")).browse).toBe("");
    expect(parseSearchView(new URLSearchParams("scope=MANGA&browse=friends")).browse).toBe("friends");
    expect(parseSearchView(new URLSearchParams("scope=STAFF&browse=friends")).browse).toBe("");
    expect(parseSearchView(new URLSearchParams("scope=CHARACTERS&browse=everyone")).browse).toBe("");
  });

  it("reads no season and no anime format for manga", () => {
    const v = parseSearchView(new URLSearchParams("scope=MANGA&season=FALL&format=TV"));
    expect(v.season).toBe("");
    expect(v.format).toEqual([]);
  });

  it("still reads a link from before several formats could be picked", () => {
    expect(parseSearchView(new URLSearchParams("format=MOVIE")).format).toEqual(["MOVIE"]);
  });

  it("keeps each format once and in the list's order, so two ways to pick them are one search", () => {
    const v = parseSearchView(new URLSearchParams("format=MOVIE&format=TV&format=MOVIE&format=NOVEL"));
    expect(v.format).toEqual(["TV", "MOVIE"]);
  });

  it("drops a bound, a score or a service AniList could not take", () => {
    const v = parseSearchView(new URLSearchParams("score=81&tag=Travel&rank=x&min=0&max=-3&service=netflix&service=10&service=10&unlisted=yes"));
    expect(v).toEqual(view({ tag: { include: ["Travel"], exclude: [] }, service: ["10"] }));
  });

  it("forgets a tag strength no tag is left to carry", () => {
    expect(parseSearchView(new URLSearchParams("rank=60")).tagRank).toBe("");
    expect(writeSearchView(new URLSearchParams(), view({ tagRank: "60" })).toString()).toBe("");
  });
});

describe("the year a search filters by", () => {
  /** AniList leaves a manga's season year null, so the same year has to be asked of the date it started. */
  it("reads a manga's year as its start date and an anime's as its season year", () => {
    expect(yearVariables("MANGA", "2020")).toEqual({ startDateLike: "2020%" });
    expect(yearVariables("ANIME", "2020")).toEqual({ seasonYear: 2020 });
  });

  it("asks for nothing without a year", () => {
    expect(yearVariables("MANGA", "")).toEqual({});
    expect(yearVariables("ANIME", "")).toEqual({});
  });

  /** A start date is matched by its leading digits, so a short year would stand for a whole decade or century. */
  it("asks for nothing for a year short of four digits, which no year the select offers is", () => {
    expect(yearVariables("MANGA", "199")).toEqual({});
    expect(yearVariables("MANGA", "2")).toEqual({});
  });

  it("drops a zero-led year from the URL, which would read as a shorter one", () => {
    for (const year of ["0199", "0002", "0000"]) {
      expect(parseSearchView(new URLSearchParams(`scope=MANGA&year=${year}`)).year).toBe("");
    }
    expect(parseSearchView(new URLSearchParams("scope=MANGA&year=1999")).year).toBe("1999");
  });
});

describe("how many filters are on", () => {
  it("counts a range once and tells the folded ones apart", () => {
    const v = view({ genre: { include: ["Action"], exclude: [] }, format: ["TV", "MOVIE"], score: "80", min: "12", max: "26", status: "FINISHED" });
    expect(activeFilters(v, true)).toEqual({ main: 3, more: 2 });
  });

  it("counts the own list only where there is one", () => {
    expect(activeFilters(view({ unlisted: true }), true).main).toBe(1);
    expect(activeFilters(view({ unlisted: true }), false).main).toBe(0);
  });

  it("counts no sort", () => {
    expect(activeFilters(view({ sort: "SCORE_DESC" }), true)).toEqual({ main: 0, more: 0 });
  });
});

describe("the episode or chapter range", () => {
  it("leaves an open end open", () => {
    expect(countRange(view({ min: "12" }))).toEqual({ from: 12, to: undefined });
    expect(countRange(view({}))).toEqual({ from: undefined, to: undefined });
  });

  it("reads a range typed the wrong way round as the one meant", () => {
    expect(countRange(view({ min: "26", max: "12" }))).toEqual({ from: 12, to: 26 });
  });
});

describe("a span of years", () => {
  it("asks for every start date inside it, the ones that name only a year included", () => {
    expect(yearVariables("ANIME", "1990-1999")).toEqual({ startDateFrom: 19891231, startDateBefore: 20000000 });
    expect(yearVariables("MANGA", "1990-")).toEqual({ startDateFrom: 19891231 });
  });

  /** AniList lets a title with no start date through an upper bound alone. */
  it("keeps undated titles out of a span open at its start", () => {
    expect(yearVariables("ANIME", "-1980")).toEqual({ startDateFrom: 10000, startDateBefore: 19810000 });
  });

  it("narrows a day of the year by the years around it", () => {
    expect(yearVariables("ANIME", "-2025", "1219")).toEqual({ startDateLike: "%1219", startDateFrom: 10000, startDateBefore: 20260000 });
    expect(yearVariables("ANIME", "2012", "1219")).toEqual({ startDateLike: "%1219", seasonYear: 2012 });
    expect(yearVariables("MANGA", "2012", "1219")).toEqual({ startDateLike: "20121219" });
  });

  it("comes back from the URL as it was written, and nothing malformed does", () => {
    for (const year of ["1990-1999", "1990-", "-1980", "1999"]) {
      const v = view({ year });
      expect(parseSearchView(writeSearchView(new URLSearchParams(), v))).toEqual(v);
    }
    for (const year of ["-", "1999-1990", "0199-2000", "90-99", "1990-1999-2000"]) {
      expect(parseSearchView(new URLSearchParams(`year=${year}`)).year).toBe("");
    }
  });

  it("reads a thumb at either end of the slider as open, and two on one year as that year", () => {
    expect(yearsOfThumbs([1960, 2027], 2027)).toBe("");
    expect(yearsOfThumbs([1990, 1999], 2027)).toBe("1990-1999");
    expect(yearsOfThumbs([1990, 2027], 2027)).toBe("1990-");
    expect(yearsOfThumbs([1960, 1980], 2027)).toBe("-1980");
    expect(yearsOfThumbs([1999, 1999], 2027)).toBe("1999");
    for (const year of ["", "1990-1999", "1990-", "-1980", "1999"]) expect(yearsOfThumbs(yearThumbs(year, 2027), 2027)).toBe(year);
  });

  it("holds a year from before the slider starts at its start", () => {
    expect(yearThumbs("1928", 2027)).toEqual([1960, 1960]);
  });
});

describe("the day and the most users", () => {
  it("keeps both in the URL and counts them as filters", () => {
    const v = view({ day: "1219", users: "15000", year: "-2025" });
    expect(parseSearchView(writeSearchView(new URLSearchParams(), v))).toEqual(v);
    expect(activeFilters(v, true)).toEqual({ main: 2, more: 1 });
  });

  it("drops a day no calendar has and a limit not on offer", () => {
    expect(parseSearchView(new URLSearchParams("day=1332&users=7"))).toEqual(SEARCH_DEFAULTS);
    expect(parseSearchView(new URLSearchParams("day=0229")).day).toBe("0229");
  });
});
