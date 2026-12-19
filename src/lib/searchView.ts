import type { MediaType } from "@/api/types";
import { EMPTY, isEmpty, type MultiValue } from "@/lib/multiFilter";
import { MEDIA_FORMATS, ORIGINS } from "@/lib/format";

/** What the search is looking for; the scope pills grew from two mediums to people and entities. */
export type Scope = "ANIME" | "MANGA" | "USERS" | "CHARACTERS" | "STAFF" | "STUDIOS" | "REVIEWS";

export const SCOPES: readonly Scope[] = ["ANIME", "MANGA", "USERS", "CHARACTERS", "STAFF", "STUDIOS", "REVIEWS"];
export const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;
export const STATUSES = ["RELEASING", "FINISHED", "NOT_YET_RELEASED", "CANCELLED", "HIATUS"] as const;
/** The sorts worth offering; relevance only means something with a query. */
export const SORTS = ["SEARCH_MATCH", "TRENDING_DESC", "POPULARITY_DESC", "SCORE_DESC", "START_DATE_DESC"] as const;
/** The two lists a people scope's "Show all" opens with nothing typed. */
export const PEOPLE_LISTS = ["birthdays", "favourites"] as const;
/** The list a media scope's "Show all" opens that is no search of AniList's: what friends are on. */
export const MEDIA_LISTS = ["friends"] as const;

/** The lowest mean scores, the most users and the tag strengths on offer; any other would be a stop nobody picks. */
export const MIN_SCORES = ["50", "60", "70", "75", "80", "85", "90"] as const;
export const MAX_USERS = ["1000", "5000", "15000", "50000"] as const;
export const TAG_RANKS = ["20", "40", "60", "80"] as const;

/** Everything the search page shows that Back should bring back, all of it in the URL. */
export interface SearchView {
  scope: Scope;
  term: string;
  genre: MultiValue;
  tag: MultiValue;
  /** One year or a span of them, as `yearSpan` reads it. */
  year: string;
  /** The month and day a title started on, "MMDD", whatever the year. */
  day: string;
  season: string;
  /** In `MEDIA_FORMATS` order, any of which a title may have. */
  format: string[];
  status: string;
  source: string;
  country: string;
  /** AniList's ids of the services a title may be on, any of them. */
  service: string[];
  /** The lowest mean score in per cent. */
  score: string;
  /** The most users that may have a title on their list. */
  users: string;
  /** How strongly a picked tag must apply, in per cent; nothing without a tag. */
  tagRank: string;
  /** Episodes of an anime or chapters of a manga, as typed; "" leaves that end open. */
  min: string;
  max: string;
  /** Only titles that are not on the viewer's list. */
  unlisted: boolean;
  sort: string;
  /** A `PEOPLE_LISTS` or `MEDIA_LISTS` list shown while nothing is searched, or "" for the browse sections. */
  browse: string;
  /** Reviews only: the best rated first instead of the newest. */
  helpful: boolean;
  /** Reviews only: the one medium they are about, or "" for both. */
  medium: "" | MediaType;
}

export const SEARCH_DEFAULTS: SearchView = {
  scope: "ANIME",
  term: "",
  genre: EMPTY,
  tag: EMPTY,
  year: "",
  day: "",
  season: "",
  format: [],
  status: "",
  source: "",
  country: "",
  service: [],
  score: "",
  users: "",
  tagRank: "",
  min: "",
  max: "",
  unlisted: false,
  sort: "SEARCH_MATCH",
  browse: "",
  helpful: false,
  medium: "",
};

/** The two scopes that browse media — everything the filter toolbar serves. */
export const isMediaScope = (s: Scope): s is "ANIME" | "MANGA" => s === "ANIME" || s === "MANGA";

/** Where the year slider starts; its first stop stands for every year before it too. */
export const YEAR_FLOOR = 1960;

/** The years a filter's text spans: "1999" is one, "1990-1999" a span, and "1990-" or "-1980" is open at one end. */
export function yearSpan(text: string): { from?: number; to?: number } {
  const [from, to = from] = text.split("-");
  return { from: from ? Number(from) : undefined, to: to ? Number(to) : undefined };
}

/** Where the slider's two thumbs stand for a filter's text, held inside its ends. */
export function yearThumbs(text: string, max: number): [number, number] {
  const { from, to } = yearSpan(text);
  const held = (year: number) => Math.min(max, Math.max(YEAR_FLOOR, year));
  return [held(from ?? YEAR_FLOOR), held(to ?? max)];
}

/** The filter two thumbs mean: a thumb at either end leaves that side open, and two on one year are that year. */
export function yearsOfThumbs([from, to]: readonly [number, number], max: number): string {
  if (from === to) return String(from);
  const start = from <= YEAR_FLOOR ? "" : String(from);
  const end = to >= max ? "" : String(to);
  return start || end ? `${start}-${end}` : "";
}

/** A well-formed year filter, or "": four digits without a leading zero, the earlier year first. */
function yearText(value: string): string {
  if (!/^(?:[1-9]\d{3}(?:-(?:[1-9]\d{3})?)?|-[1-9]\d{3})$/.test(value)) return "";
  const { from, to } = yearSpan(value);
  return from !== undefined && to !== undefined && from > to ? "" : value;
}

/** A month and a day as "MMDD", or "" for one no calendar has; a leap year stands in, so the 29th of February passes. */
function dayText(value: string | null): string {
  if (!value || !/^\d{4}$/.test(value)) return "";
  const date = new Date(Date.UTC(2024, Number(value.slice(0, 2)) - 1, Number(value.slice(2))));
  return date.toISOString().slice(5, 10).replace("-", "") === value ? value : "";
}

export interface YearVariables {
  seasonYear?: number;
  startDateLike?: string;
  startDateFrom?: number;
  startDateBefore?: number;
}

/** One year narrows anime by season year and manga, which have none, by start date; a span goes by start date for both. */
export function yearVariables(type: MediaType, years = "", day = ""): YearVariables {
  const text = yearText(years);
  const anyYear: YearVariables = day ? { startDateLike: `%${day}` } : {};
  if (!text) return anyYear;
  const { from, to } = yearSpan(text);
  if (from !== undefined && from === to) {
    return type === "MANGA" ? { startDateLike: `${from}${day || "%"}` } : { ...anyYear, seasonYear: from };
  }
  return {
    ...anyYear,
    // Never an upper bound alone: AniList lets every title without a start date through one.
    startDateFrom: from === undefined ? 10000 : (from - 1) * 10000 + 1231,
    ...(to !== undefined && { startDateBefore: (to + 1) * 10000 }),
  };
}

/** How many filters are on, in the column itself and behind its fold; a sort is none, and neither is an absent list. */
export function activeFilters(v: SearchView, hasList: boolean): { main: number; more: number } {
  const count = (...on: boolean[]) => on.filter(Boolean).length;
  return {
    main: count(!isEmpty(v.genre), v.format.length > 0, v.service.length > 0, !!v.score, !!v.year, !!v.day, !!v.season, v.unlisted && hasList),
    more: count(!isEmpty(v.tag), !!v.tagRank, !!v.users, !!(v.min || v.max), !!v.status, !!v.source, !!v.country),
  };
}

/** The typed range as numbers, its ends swapped when they were typed the wrong way round. */
export function countRange({ min, max }: Pick<SearchView, "min" | "max">): { from?: number; to?: number } {
  const from = min ? Number(min) : undefined;
  const to = max ? Number(max) : undefined;
  return from !== undefined && to !== undefined && from > to ? { from: to, to: from } : { from, to };
}

/** The two scopes whose people have birthdays and favourites to browse. */
export const isPeopleScope = (s: Scope): s is "CHARACTERS" | "STAFF" => s === "CHARACTERS" || s === "STAFF";

const oneOf = (value: string | null, allowed: readonly string[]): string => (value && allowed.includes(value) ? value : "");

/** One repeated param per pick, an exclusion led by a minus, so a name holding a comma stays whole. */
function readMulti(params: URLSearchParams, key: string): MultiValue {
  const all = params.getAll(key).filter(Boolean);
  if (all.length === 0) return EMPTY;
  return {
    include: all.filter((v) => !v.startsWith("-")),
    exclude: all.filter((v) => v.startsWith("-")).map((v) => v.slice(1)),
  };
}

/** A count as a field holds it: one to four digits, none of them a leading zero. */
const countOf = (value: string | null): string => (value && /^[1-9]\d{0,3}$/.test(value) ? value : "");

/** A hand-edited or stale URL falls back value by value, since an unknown enum would make AniList refuse the query. */
export function parseSearchView(params: URLSearchParams): SearchView {
  const scope = (SCOPES as readonly string[]).includes(params.get("scope") ?? "")
    ? (params.get("scope") as Scope)
    : "ANIME";
  const type = scope === "MANGA" ? "MANGA" : "ANIME";
  const year = params.get("year") ?? "";
  const source = params.get("source") ?? "";
  const tag = readMulti(params, "tag");
  const formats = params.getAll("format");
  return {
    scope,
    term: (params.get("q") ?? "").trim(),
    genre: readMulti(params, "genre"),
    tag,
    // A leading zero would turn into a shorter year, and a manga's start date is matched by its leading digits.
    year: yearText(year),
    day: dayText(params.get("day")),
    // Seasons exist for anime alone, as the toolbar offers them.
    season: scope === "ANIME" ? oneOf(params.get("season"), SEASONS) : "",
    format: MEDIA_FORMATS[type].filter((f) => formats.includes(f)),
    status: oneOf(params.get("status"), STATUSES),
    source: /^[A-Z_]+$/.test(source) ? source : "",
    country: oneOf(params.get("country"), ORIGINS),
    service: [...new Set(params.getAll("service"))].filter((id) => /^[1-9]\d{0,5}$/.test(id)),
    score: oneOf(params.get("score"), MIN_SCORES),
    users: oneOf(params.get("users"), MAX_USERS),
    tagRank: isEmpty(tag) ? "" : oneOf(params.get("rank"), TAG_RANKS),
    min: countOf(params.get("min")),
    max: countOf(params.get("max")),
    unlisted: params.get("unlisted") === "1",
    sort: oneOf(params.get("sort"), SORTS) || "SEARCH_MATCH",
    browse: oneOf(params.get("browse"), isPeopleScope(scope) ? PEOPLE_LISTS : isMediaScope(scope) ? MEDIA_LISTS : []),
    helpful: scope === "REVIEWS" && params.get("order") === "helpful",
    medium: scope === "REVIEWS" ? (oneOf(params.get("medium"), ["ANIME", "MANGA"]) as SearchView["medium"]) : "",
  };
}

/** Every key the view owns, in the one order they are written. */
const OWNED_KEYS = ["scope", "q", "genre", "tag", "year", "day", "season", "format", "status", "source", "country", "service", "score", "users", "rank", "min", "max", "unlisted", "sort", "browse", "order", "medium"] as const;

/** Writes only what differs from a fresh search, so an untouched page keeps a bare URL. */
export function writeSearchView(prev: URLSearchParams, view: SearchView): URLSearchParams {
  const p = new URLSearchParams(prev);
  // Dropping every owned key first and appending in one order makes the result a fixpoint: writing it again changes nothing.
  for (const key of OWNED_KEYS) p.delete(key);
  const single = (key: string, value: string, def = "") => {
    if (value !== def) p.append(key, value);
  };
  const multi = (key: string, value: MultiValue) => {
    for (const v of value.include) p.append(key, v);
    for (const v of value.exclude) p.append(key, `-${v}`);
  };
  single("scope", view.scope, "ANIME");
  single("q", view.term.trim());
  multi("genre", view.genre);
  multi("tag", view.tag);
  single("year", view.year);
  single("day", view.day);
  single("season", view.season);
  for (const f of view.format) p.append("format", f);
  single("status", view.status);
  single("source", view.source);
  single("country", view.country);
  for (const id of view.service) p.append("service", id);
  single("score", view.score);
  single("users", view.users);
  // A strength without a tag narrows nothing, so it would only make one search two.
  if (!isEmpty(view.tag)) single("rank", view.tagRank);
  single("min", view.min);
  single("max", view.max);
  if (view.unlisted) p.append("unlisted", "1");
  single("sort", view.sort, "SEARCH_MATCH");
  single("browse", view.browse);
  single("order", view.helpful ? "helpful" : "");
  single("medium", view.medium);
  return p;
}
