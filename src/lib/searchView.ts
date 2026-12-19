import type { MediaType } from "@/api/types";
import { EMPTY, isEmpty, type MultiValue } from "@/lib/multiFilter";
import { MEDIA_FORMATS, ORIGINS } from "@/lib/format";

/** What the search is looking for; the scope pills grew from two mediums to people and entities. */
export type Scope = "ANIME" | "MANGA" | "USERS" | "CHARACTERS" | "STAFF" | "STUDIOS";

export const SCOPES: readonly Scope[] = ["ANIME", "MANGA", "USERS", "CHARACTERS", "STAFF", "STUDIOS"];
export const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;
export const STATUSES = ["RELEASING", "FINISHED", "NOT_YET_RELEASED", "CANCELLED", "HIATUS"] as const;
/** The sorts worth offering; relevance only means something with a query. */
export const SORTS = ["SEARCH_MATCH", "TRENDING_DESC", "POPULARITY_DESC", "SCORE_DESC", "START_DATE_DESC"] as const;
/** The two lists a people scope's "Show all" opens with nothing typed. */
export const PEOPLE_LISTS = ["birthdays", "favourites"] as const;

/** The lowest mean scores and tag strengths on offer, in per cent; any other would be a stop nobody picks. */
export const MIN_SCORES = ["50", "60", "70", "75", "80", "85", "90"] as const;
export const TAG_RANKS = ["20", "40", "60", "80"] as const;

/** Everything the search page shows that Back should bring back, all of it in the URL. */
export interface SearchView {
  scope: Scope;
  term: string;
  genre: MultiValue;
  tag: MultiValue;
  year: string;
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
  /** How strongly a picked tag must apply, in per cent; nothing without a tag. */
  tagRank: string;
  /** Episodes of an anime or chapters of a manga, as typed; "" leaves that end open. */
  min: string;
  max: string;
  /** Only titles that are not on the viewer's list. */
  unlisted: boolean;
  sort: string;
  /** Characters and staff only: a `PEOPLE_LISTS` list shown while nothing is typed, or "" for the browse sections. */
  browse: string;
}

export const SEARCH_DEFAULTS: SearchView = {
  scope: "ANIME",
  term: "",
  genre: EMPTY,
  tag: EMPTY,
  year: "",
  season: "",
  format: [],
  status: "",
  source: "",
  country: "",
  service: [],
  score: "",
  tagRank: "",
  min: "",
  max: "",
  unlisted: false,
  sort: "SEARCH_MATCH",
  browse: "",
};

/** The two scopes that browse media — everything the filter toolbar serves. */
export const isMediaScope = (s: Scope): s is "ANIME" | "MANGA" => s === "ANIME" || s === "MANGA";

/** A year narrows anime by AniList's season year and manga by their start date, since a manga's season year is null. */
export function yearVariables(type: MediaType, year: number | undefined): { seasonYear?: number; startDateLike?: string } {
  // Below four digits the start-date pattern would match a whole decade or century of manga.
  if (!year || year < 1000) return {};
  return type === "MANGA" ? { startDateLike: `${year}%` } : { seasonYear: year };
}

/** How many filters are on, in the column itself and behind its fold; a sort is none, and neither is an absent list. */
export function activeFilters(v: SearchView, hasList: boolean): { main: number; more: number } {
  const count = (...on: boolean[]) => on.filter(Boolean).length;
  return {
    main: count(!isEmpty(v.genre), v.format.length > 0, v.service.length > 0, !!v.score, !!v.year, !!v.season, v.unlisted && hasList),
    more: count(!isEmpty(v.tag), !!v.tagRank, !!(v.min || v.max), !!v.status, !!v.source, !!v.country),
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
    year: /^[1-9]\d{3}$/.test(year) ? year : "",
    // Seasons exist for anime alone, as the toolbar offers them.
    season: scope === "ANIME" ? oneOf(params.get("season"), SEASONS) : "",
    format: MEDIA_FORMATS[type].filter((f) => formats.includes(f)),
    status: oneOf(params.get("status"), STATUSES),
    source: /^[A-Z_]+$/.test(source) ? source : "",
    country: oneOf(params.get("country"), ORIGINS),
    service: [...new Set(params.getAll("service"))].filter((id) => /^[1-9]\d{0,5}$/.test(id)),
    score: oneOf(params.get("score"), MIN_SCORES),
    tagRank: isEmpty(tag) ? "" : oneOf(params.get("rank"), TAG_RANKS),
    min: countOf(params.get("min")),
    max: countOf(params.get("max")),
    unlisted: params.get("unlisted") === "1",
    sort: oneOf(params.get("sort"), SORTS) || "SEARCH_MATCH",
    browse: isPeopleScope(scope) ? oneOf(params.get("browse"), PEOPLE_LISTS) : "",
  };
}

/** Every key the view owns, in the one order they are written. */
const OWNED_KEYS = ["scope", "q", "genre", "tag", "year", "season", "format", "status", "source", "country", "service", "score", "rank", "min", "max", "unlisted", "sort", "browse"] as const;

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
  single("season", view.season);
  for (const f of view.format) p.append("format", f);
  single("status", view.status);
  single("source", view.source);
  single("country", view.country);
  for (const id of view.service) p.append("service", id);
  single("score", view.score);
  // A strength without a tag narrows nothing, so it would only make one search two.
  if (!isEmpty(view.tag)) single("rank", view.tagRank);
  single("min", view.min);
  single("max", view.max);
  if (view.unlisted) p.append("unlisted", "1");
  single("sort", view.sort, "SEARCH_MATCH");
  single("browse", view.browse);
  return p;
}
