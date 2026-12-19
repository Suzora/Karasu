import { describe, expect, it } from "vitest";
import {
  MEDIA_SECTIONS,
  birthdayDay,
  isSequel,
  browseVariables,
  cutSection,
  rowRequestSize,
  sectionOfView,
  sectionPeriod,
  showAllView,
} from "./browseSections";
import { SEARCH_DEFAULTS, parseSearchView, writeSearchView } from "./searchView";
import type { Period } from "./seasonView";

const QUERIES = import.meta.glob("/src/api/queries.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const queries = Object.values(QUERIES)[0];

const OWN = { gemScore: 80, gemUsers: 15001 };

const FALL: Period = { season: "FALL", year: 2026 };

describe("browse sections", () => {
  /** A section the table names but the query lacks would draw an empty row forever. */
  it("asks the browse query for every section it draws, and for nothing else", () => {
    for (const [type, name] of [["ANIME", "ANIME_BROWSE_QUERY"], ["MANGA", "MANGA_BROWSE_QUERY"]] as const) {
      const body = queries.split(`const ${name} = \``)[1]?.split("`;")[0] ?? "";
      const aliases = [...body.matchAll(/^\s*(\w+): Page\(/gm)].map((m) => m[1]);
      expect(aliases).toEqual([...MEDIA_SECTIONS[type]]);
    }
  });

  it("asks a row for what the setting draws plus a few, between twelve and AniList's page cap", () => {
    expect(rowRequestSize(4)).toBe(12);
    expect(rowRequestSize(8)).toBe(12);
    expect(rowRequestSize(10)).toBe(14);
    expect(rowRequestSize(40)).toBe(44);
    expect(rowRequestSize(60)).toBe(50);
  });

  it("names this season and the next for anime, across a year's end, and no season for manga", () => {
    expect(browseVariables("ANIME", FALL, 12)).toEqual({ perPage: 12, ...OWN, season: "FALL", year: 2026, nextSeason: "WINTER", nextYear: 2027 });
    expect(browseVariables("MANGA", FALL, 12)).toEqual({ perPage: 12, ...OWN });
  });

  it("dates only the two season sections", () => {
    expect(sectionPeriod("season", FALL)).toEqual(FALL);
    expect(sectionPeriod("nextSeason", FALL)).toEqual({ season: "WINTER", year: 2027 });
    expect(sectionPeriod("trending", FALL)).toBeNull();
    expect(sectionPeriod("top", FALL)).toBeNull();
  });

  describe("Show all", () => {
    it("opens the grid with the section's own sort and filters", () => {
      expect(showAllView("ANIME", "trending", FALL)).toEqual({ ...SEARCH_DEFAULTS, sort: "TRENDING_DESC" });
      expect(showAllView("ANIME", "nextSeason", FALL)).toEqual({ ...SEARCH_DEFAULTS, sort: "POPULARITY_DESC", season: "WINTER", year: "2027" });
      expect(showAllView("MANGA", "manhwa", FALL)).toEqual({ ...SEARCH_DEFAULTS, scope: "MANGA", sort: "POPULARITY_DESC", country: "KR" });
      expect(showAllView("MANGA", "top", FALL)).toEqual({ ...SEARCH_DEFAULTS, scope: "MANGA", sort: "SCORE_DESC" });
    });

    /** The view goes into the URL, and a value the parser drops would land Back on a different grid. */
    it("writes a view the URL brings back whole", () => {
      for (const type of ["ANIME", "MANGA"] as const) {
        for (const key of MEDIA_SECTIONS[type]) {
          const v = showAllView(type, key, FALL);
          expect(parseSearchView(writeSearchView(new URLSearchParams(), v))).toEqual(v);
        }
      }
    });

    it("never opens the empty view, which shows the sections again", () => {
      const bare = writeSearchView(new URLSearchParams(), SEARCH_DEFAULTS).toString();
      for (const type of ["ANIME", "MANGA"] as const) {
        for (const key of MEDIA_SECTIONS[type]) {
          expect(writeSearchView(new URLSearchParams(), { ...showAllView(type, key, FALL), scope: "ANIME" }).toString()).not.toBe(bare);
        }
      }
    });

    it("is recognised as its section, and stops being one once refined", () => {
      for (const type of ["ANIME", "MANGA"] as const) {
        for (const key of MEDIA_SECTIONS[type]) expect(sectionOfView(showAllView(type, key, FALL), FALL)).toBe(key);
      }
      expect(sectionOfView({ ...showAllView("ANIME", "trending", FALL), term: "frieren" }, FALL)).toBeNull();
      expect(sectionOfView({ ...showAllView("ANIME", "top", FALL), genre: { include: ["Drama"], exclude: [] } }, FALL)).toBeNull();
      expect(sectionOfView(SEARCH_DEFAULTS, FALL)).toBeNull();
      expect(sectionOfView({ ...SEARCH_DEFAULTS, scope: "STAFF" }, FALL)).toBeNull();
    });

    it("stops naming last season's section once the season has turned", () => {
      const view = showAllView("ANIME", "season", { season: "SUMMER", year: 2026 });
      expect(sectionOfView(view, FALL)).toBeNull();
    });

    it("reads a cleared season filter on a season section as all-time popular, which it then is", () => {
      expect(sectionOfView({ ...showAllView("ANIME", "season", FALL), season: "", year: "" }, FALL)).toBe("popular");
    });
  });

  describe("cutting a section to what it draws", () => {
    const title = (id: number, genres: string[] = []) => ({ id, isAdult: false, genres });

    it("lets the next title fill a hidden one's place and keeps AniList's rank on it", () => {
      const { shown, hidden } = cutSection([title(1), title(2, ["Ecchi"]), title(3), title(4)], 3, "strict");
      expect(shown.map((x) => [x.media.id, x.rank])).toEqual([[1, 1], [3, 3], [4, 4]]);
      expect(hidden).toEqual([[2, "suggestive"]]);
    });

    /** The notice is a claim about what the screen left out, so a title past the drawn ones is not part of it. */
    it("counts no hidden title past the titles the section draws", () => {
      const { shown, hidden } = cutSection([title(1), title(2), title(3, ["Ecchi"])], 2, "strict");
      expect(shown.map((x) => x.media.id)).toEqual([1, 2]);
      expect(hidden).toEqual([]);
    });

    it("hides nothing with the filter off", () => {
      const { shown, hidden } = cutSection([title(1, ["Ecchi"]), { id: 2, isAdult: true, genres: [] }], 5, "off");
      expect(shown).toHaveLength(2);
      expect(hidden).toEqual([]);
    });
  });

  it("keys birthdays by AniList's UTC day, not the local one", () => {
    expect(birthdayDay(new Date("2026-10-16T23:30:00Z"))).toBe("2026-10-16");
    expect(birthdayDay(new Date("2026-10-17T00:30:00Z"))).toBe("2026-10-17");
  });
});

describe("the hidden gems", () => {
  it("opens the gems' own bounds", () => {
    expect(showAllView("MANGA", "gems", FALL)).toEqual({ ...SEARCH_DEFAULTS, scope: "MANGA", sort: "POPULARITY_DESC", score: "80", users: "15000" });
  });

  it("knows a sequel by what comes before it", () => {
    const of = (...types: string[]) => ({ relations: { edges: types.map((relationType) => ({ relationType })) } });
    expect(isSequel(of("SOURCE", "PREQUEL"))).toBe(true);
    expect(isSequel(of("SEQUEL", "SOURCE"))).toBe(false);
    expect(isSequel({ relations: null })).toBe(false);
  });
});
