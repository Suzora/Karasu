import type { MediaType } from "@/api/types";
import { blockReason, type BlockReason, type ContentFilterLevel, type Filterable } from "@/lib/contentFilter";
import { SEARCH_DEFAULTS, writeSearchView, type SearchView } from "@/lib/searchView";
import { shiftSeason, type Period } from "@/lib/seasonView";

/** A section of the search page with nothing typed; each key is an alias in its medium's browse query. */
export type MediaSectionKey = "trending" | "season" | "nextSeason" | "popular" | "manhwa" | "day" | "gems" | "top";

/** Each medium's sections in the order they stack, AniList's own order with the day and the gems between. */
export const MEDIA_SECTIONS: Record<MediaType, readonly MediaSectionKey[]> = {
  ANIME: ["trending", "day", "season", "nextSeason", "popular", "gems", "top"],
  MANGA: ["trending", "day", "popular", "manhwa", "gems", "top"],
};

/** The ranked section draws this many rows, and its alias asks for exactly that many. */
export const TOP_ROWS = 10;

/** What makes a hidden gem: a mean score of at least this, on at most this many lists. */
export const GEM_SCORE = 80;
export const GEM_USERS = 15000;

/** Whether something comes before a title, so it is no place to start. */
export const isSequel = (m: { relations?: { edges: { relationType: string | null }[] | null } | null }): boolean =>
  m.relations?.edges?.some((e) => e.relationType === "PREQUEL") === true;

/** Titles from the oldest to the newest, for the line of years; one without a year has no place on it. */
export const byYear = <T extends { startDate?: { year: number | null } | null }>(media: readonly T[]): T[] =>
  media.filter((m) => m.startDate?.year).sort((a, b) => a.startDate!.year! - b.startDate!.year!);

/** AniList's largest page. */
const PAGE_CAP = 50;

/** Titles asked per cover row: the row the setting draws plus a few the content filter may take, never under twelve. */
export function rowRequestSize(coverCols: number): number {
  return Math.min(PAGE_CAP, Math.max(12, coverCols + 4));
}

/** The reader's month and day as "MMDD", for the titles that started on it in another year. */
export function localDay(now: Date): string {
  return `${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
}

/** A "MMDD" day in the reader's language, such as "3. März"; "" for none. */
export function dayLabel(day: string, lang: string): string {
  if (!day) return "";
  const date = new Date(Date.UTC(2024, Number(day.slice(0, 2)) - 1, Number(day.slice(2))));
  return date.toLocaleDateString(lang, { day: "numeric", month: "long", timeZone: "UTC" });
}

/** The browse query's own variables; the content filter and the score format are the caller's, and manga has no seasons. */
export function browseVariables(type: MediaType, now: Period, perPage: number, today: Date) {
  // The score's bound lets its own value through and the users' does not, so only the latter is one past it.
  const own = { day: `%${localDay(today)}`, thisYear: today.getFullYear() * 10000, gemScore: GEM_SCORE, gemUsers: GEM_USERS + 1 };
  if (type === "MANGA") return { perPage, ...own };
  const next = shiftSeason(now, 1);
  return { perPage, ...own, season: now.season, year: now.year, nextSeason: next.season, nextYear: next.year };
}

/** The season a section is about, for the line beside its title; null for a section with none. */
export function sectionPeriod(key: MediaSectionKey, now: Period): Period | null {
  if (key === "season") return now;
  if (key === "nextSeason") return shiftSeason(now, 1);
  return null;
}

/** The search a section's "Show all" opens: the same sort and filters as the section, in the paged grid. */
export function showAllView(type: MediaType, key: MediaSectionKey, now: Period, today: Date): SearchView {
  const base: SearchView = { ...SEARCH_DEFAULTS, scope: type };
  const period = sectionPeriod(key, now);
  switch (key) {
    case "trending":
      return { ...base, sort: "TRENDING_DESC" };
    case "season":
    case "nextSeason":
      return { ...base, sort: "POPULARITY_DESC", season: period!.season, year: String(period!.year) };
    case "popular":
      return { ...base, sort: "POPULARITY_DESC" };
    case "manhwa":
      return { ...base, sort: "POPULARITY_DESC", country: "KR" };
    case "day":
      return { ...base, sort: "POPULARITY_DESC", day: localDay(today), year: `-${today.getFullYear() - 1}` };
    case "gems":
      return { ...base, sort: "POPULARITY_DESC", score: String(GEM_SCORE), users: String(GEM_USERS) };
    case "top":
      return { ...base, sort: "SCORE_DESC" };
  }
}

/** A section's drawn titles, at most `room` with AniList's rank each, and the hidden ones that would have taken a place. */
export function cutSection<T extends Filterable & { id: number }>(media: readonly T[], room: number, level: ContentFilterLevel) {
  const shown: { media: T; rank: number }[] = [];
  const hidden: [number, BlockReason][] = [];
  for (const [i, m] of media.entries()) {
    if (shown.length >= room) break;
    const reason = blockReason(m, level);
    if (reason) hidden.push([m.id, reason]);
    else shown.push({ media: m, rank: i + 1 });
  }
  return { shown, hidden };
}

/** Compared in the URL's own spelling, so two views that write the same address are the same view. */
const spelled = (view: SearchView) => writeSearchView(new URLSearchParams(), view).toString();

/** The section whose "Show all" a view is exactly, so the grid can name it; any refinement makes it a search of its own. */
export function sectionOfView(view: SearchView, now: Period): MediaSectionKey | null {
  const { scope } = view;
  if (scope !== "ANIME" && scope !== "MANGA") return null;
  const today = new Date();
  const mine = spelled(view);
  return MEDIA_SECTIONS[scope].find((key) => spelled(showAllView(scope, key, now, today)) === mine) ?? null;
}

/** AniList's day for `isBirthday`, which turns at UTC midnight; it keys the cached answer so a day's birthdays end with it. */
export function birthdayDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}
