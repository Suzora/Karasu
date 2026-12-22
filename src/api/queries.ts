import type { TaggedMedia } from "@/lib/statTitles";
import { PERSON_NAME, type PersonNameParts } from "@/lib/personName";
import { currentScoreFormat, gql, TTL } from "./anilist";
import { normalizeStatsBlock } from "@/lib/score";
import type { ScoreFormat } from "@/lib/scoreFormat";
import type { EpisodeTrend } from "@/lib/scoreTrend";
import type { VoiceLanguage } from "@/lib/voiceLanguage";
import { adultVars } from "@/lib/contentFilter";
import { chunk } from "@/lib/chunk";
import { seasonOf, type Period } from "@/lib/seasonView";
import { browseVariables, type MediaSectionKey } from "@/lib/browseSections";
import { yearVariables } from "@/lib/searchView";
import type {
  FuzzyDate,
  Media,
  MediaListStatus,
  MediaTitle,
  MediaType,
} from "./types";
// Re-exported because several stats/detail consumers import it from here.
export type { FuzzyDate };

/** Spread into every query that selects an entry's score, so scores arrive in the account's own scale. */
const scoreFormatVar = () => ({ scoreFormat: currentScoreFormat() });

/** Media fields for discovery grids, including the user's own list entry. */
const MEDIA_FIELDS = `
  id
  idMal
  type
  title { romaji english native }
  coverImage { large }
  episodes
  chapters
  volumes
  format
  countryOfOrigin
  status
  season
  seasonYear
  averageScore: weightedScore
  genres
  synonyms
  isAdult
  nextAiringEpisode { episode airingAt }
  mediaListEntry { id status progress score(format: $scoreFormat) repeat notes }
`;

export interface ListEntryStub {
  id: number;
  status: MediaListStatus;
  progress: number;
  score: number;
  repeat: number;
  notes: string | null;
}

export interface MediaWithListStatus extends Media {
  type: MediaType;
  mediaListEntry: ListEntryStub | null;
}

// `$isAdult` filters server-side: a page filtered only on arrival can come back nearly empty.
const SEARCH_QUERY = `
query ($search: String!, $type: MediaType!, $page: Int, $isAdult: Boolean, $scoreFormat: ScoreFormat) {
  Page(page: $page, perPage: 30) {
    pageInfo { hasNextPage }
    media(search: $search, type: $type, sort: SEARCH_MATCH, isAdult: $isAdult) {
      ${MEDIA_FIELDS}
    }
  }
}`;

export async function searchMedia(
  search: string,
  type: MediaType,
  page = 1,
  isAdult?: boolean,
) {
  const data = await gql<{
    Page: { pageInfo: { hasNextPage: boolean }; media: MediaWithListStatus[] };
  }>(SEARCH_QUERY, { search, type, page, ...adultVars(isAdult), ...scoreFormatVar() }, { source: "search" });
  return data.Page;
}

/** The filterable search: an absent variable is no filter to AniList, so one query serves every combination. */
const BROWSE_QUERY = `
query ($search: String, $type: MediaType!, $page: Int, $isAdult: Boolean, $genreIn: [String], $genreNotIn: [String], $tagIn: [String], $tagNotIn: [String], $seasonYear: Int, $startDateLike: String, $startDateFrom: FuzzyDateInt, $startDateBefore: FuzzyDateInt, $popularityBelow: Int, $season: MediaSeason, $formatIn: [MediaFormat], $status: MediaStatus, $source: MediaSource, $countryOfOrigin: CountryCode, $serviceIn: [Int], $averageScore: Int, $tagRank: Int, $episodesFrom: Int, $episodesTo: Int, $chaptersFrom: Int, $chaptersTo: Int, $onList: Boolean, $sort: [MediaSort], $scoreFormat: ScoreFormat) {
  Page(page: $page, perPage: 30) {
    pageInfo { hasNextPage }
    media(search: $search, type: $type, isAdult: $isAdult, genre_in: $genreIn, genre_not_in: $genreNotIn, tag_in: $tagIn, tag_not_in: $tagNotIn, seasonYear: $seasonYear, startDate_like: $startDateLike, startDate_greater: $startDateFrom, startDate_lesser: $startDateBefore, popularity_lesser: $popularityBelow, season: $season, format_in: $formatIn, status: $status, source: $source, countryOfOrigin: $countryOfOrigin, licensedById_in: $serviceIn, averageScore_greater: $averageScore, minimumTagRank: $tagRank, episodes_greater: $episodesFrom, episodes_lesser: $episodesTo, chapters_greater: $chaptersFrom, chapters_lesser: $chaptersTo, onList: $onList, sort: $sort) {
      ${MEDIA_FIELDS}
    }
  }
}`;

/** Every `MediaSource` the enum has, verified by introspection; the labels live in `lib/format`'s `sourceLabel`. */
export const MEDIA_SOURCES = [
  "ORIGINAL",
  "MANGA",
  "LIGHT_NOVEL",
  "WEB_NOVEL",
  "NOVEL",
  "VISUAL_NOVEL",
  "VIDEO_GAME",
  "GAME",
  "DOUJINSHI",
  "ANIME",
  "LIVE_ACTION",
  "COMIC",
  "MULTIMEDIA_PROJECT",
  "PICTURE_BOOK",
  "OTHER",
] as const;

export interface BrowseFilters {
  search?: string;
  /** Genres that must all be present. */
  genreIn?: string[];
  /** Genres that must all be absent. */
  genreNotIn?: string[];
  tagIn?: string[];
  tagNotIn?: string[];
  /** The year or years a title is from; `yearVariables` decides which of AniList's fields they filter. */
  year?: string;
  /** The month and day it started on, as "MMDD". */
  day?: string;
  season?: Season;
  /** Any of these formats. */
  formats?: string[];
  status?: string;
  source?: string;
  countryOfOrigin?: string;
  /** Any of these services, by AniList's id. */
  services?: number[];
  /** The lowest mean score, itself included. */
  minScore?: number;
  /** The most users that may list it, the number itself included. */
  maxUsers?: number;
  /** How strongly the tags must apply, itself included; nothing without a tag. */
  minTagRank?: number;
  /** Episodes of an anime, chapters of a manga, both ends included. */
  countFrom?: number;
  countTo?: number;
  /** Leaves out what the viewer lists; AniList needs the account for it. */
  unlisted?: boolean;
  /** A MediaSort value; defaults server-side matter, so always pass one. */
  sort: string;
}

/** AniList's lower score bound takes its own value in; every other bound here leaves it out (measured 2026-12-19). */
function boundVariables(type: MediaType, f: BrowseFilters) {
  const above = f.countFrom === undefined ? undefined : f.countFrom - 1;
  const below = f.countTo === undefined ? undefined : f.countTo + 1;
  const tagged = !!(f.tagIn?.length || f.tagNotIn?.length);
  return {
    averageScore: f.minScore,
    popularityBelow: f.maxUsers === undefined ? undefined : f.maxUsers + 1,
    tagRank: tagged && f.minTagRank ? f.minTagRank - 1 : undefined,
    ...(type === "MANGA" ? { chaptersFrom: above, chaptersTo: below } : { episodesFrom: above, episodesTo: below }),
  };
}

export async function browseMedia(
  type: MediaType,
  filters: BrowseFilters,
  page = 1,
  isAdult?: boolean,
) {
  const data = await gql<{
    Page: { pageInfo: { hasNextPage: boolean }; media: MediaWithListStatus[] };
  }>(BROWSE_QUERY, {
    type,
    page,
    search: filters.search || undefined,
    // `undefined` rather than `[]`: an absent argument is no filter, while `genre_in: []` is a filter matching nothing.
    genreIn: filters.genreIn?.length ? filters.genreIn : undefined,
    genreNotIn: filters.genreNotIn?.length ? filters.genreNotIn : undefined,
    tagIn: filters.tagIn?.length ? filters.tagIn : undefined,
    tagNotIn: filters.tagNotIn?.length ? filters.tagNotIn : undefined,
    ...yearVariables(type, filters.year, filters.day),
    season: filters.season || undefined,
    formatIn: filters.formats?.length ? filters.formats : undefined,
    status: filters.status || undefined,
    source: filters.source || undefined,
    countryOfOrigin: filters.countryOfOrigin || undefined,
    serviceIn: filters.services?.length ? filters.services : undefined,
    ...boundVariables(type, filters),
    onList: filters.unlisted ? false : undefined,
    sort: [filters.sort],
    ...adultVars(isAdult),
    ...scoreFormatVar(),
  },
    { source: "search" },
  );
  return data.Page;
}

const LINK_SOURCES_QUERY = `
query ($type: ExternalLinkMediaType) {
  ExternalLinkSourceCollection(type: STREAMING, mediaType: $type) { id site language isDisabled }
}`;

/** A service a title can be watched or read on, as AniList lists it. */
export interface LinkService {
  id: number;
  site: string;
  /** The English name of the one language it serves, where AniList names one. */
  language: string | null;
}

/** Every service AniList knows for one medium, by name; no service is named in the code. */
export async function linkServices(type: MediaType): Promise<LinkService[]> {
  const data = await gql<{ ExternalLinkSourceCollection: ((LinkService & { isDisabled: boolean | null }) | null)[] | null }>(
    LINK_SOURCES_QUERY,
    { type },
    { source: "linkSources", ttlSec: TTL.week },
  );
  return (data.ExternalLinkSourceCollection ?? [])
    .filter((s) => s !== null)
    .filter((s) => !s.isDisabled)
    .map(({ id, site, language }) => ({ id, site, language }))
    .sort((a, b) => a.site.localeCompare(b.site));
}

/** The server-defined filter vocabularies; adult-only tags carry their flag so the content filter can drop them. */
const GENRE_TAG_QUERY = `
query {
  GenreCollection
  MediaTagCollection { name isAdult }
}`;

export interface GenreTagCollections {
  genres: string[];
  tags: { name: string; isAdult: boolean | null }[];
}

export async function genreTagCollections(): Promise<GenreTagCollections> {
  const data = await gql<{
    GenreCollection: (string | null)[] | null;
    MediaTagCollection: { name: string; isAdult: boolean | null }[] | null;
  }>(GENRE_TAG_QUERY, {}, { source: "genreTags", ttlSec: TTL.week });
  return {
    genres: (data.GenreCollection ?? []).filter((g): g is string => !!g),
    tags: data.MediaTagCollection ?? [],
  };
}

const SEASONAL_QUERY = `
query ($season: MediaSeason!, $year: Int!, $page: Int, $isAdult: Boolean, $scoreFormat: ScoreFormat) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(season: $season, seasonYear: $year, type: ANIME, sort: POPULARITY_DESC, isAdult: $isAdult) {
      ${MEDIA_FIELDS}
    }
  }
}`;

/** The hero's ten titles with their wide art, and their relatives' banners for one AniList has none for yet. */
const SEASON_HERO_QUERY = `
query ($season: MediaSeason!, $year: Int!, $isAdult: Boolean) {
  Page(page: 1, perPage: 10) {
    media(season: $season, seasonYear: $year, type: ANIME, sort: POPULARITY_DESC, isAdult: $isAdult) {
      id
      type
      title { romaji english native }
      bannerImage
      coverImage { extraLarge large color }
      relations { edges { relationType(version: 3) node { id bannerImage isAdult genres } } }
      format
      status
      episodes
      nextAiringEpisode { episode }
      averageScore: weightedScore
      genres
      isAdult
    }
  }
}`;

/** A relative's share of a title's wide art: enough to lend its banner and to ask the content filter first. */
export interface RelationArt {
  id: number;
  bannerImage: string | null;
  isAdult: boolean | null;
  genres: string[] | null;
}

/** What the Overview's hero draws. A deliberate subset of `Media`. */
export interface HeroMedia {
  id: number;
  type: MediaType;
  title: MediaTitle;
  bannerImage: string | null;
  coverImage: { extraLarge: string | null; large: string | null; color: string | null };
  /** Only for `bannerSource`: the banner a relative lends while the title has none of its own. */
  relations: { edges: { relationType: string; node: RelationArt }[] } | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  nextAiringEpisode: { episode: number } | null;
  averageScore: number | null;
  genres: string[] | null;
  isAdult: boolean | null;
}

export async function seasonHero(
  season: Season,
  year: number,
  isAdult?: boolean,
): Promise<HeroMedia[]> {
  const data = await gql<{ Page: { media: HeroMedia[] } }>(SEASON_HERO_QUERY, {
    season,
    year,
    ...adultVars(isAdult),
  },
    { source: "seasonHero", ttlSec: 6 * TTL.hour },
  );
  return data.Page.media ?? [];
}

export type Season = "WINTER" | "SPRING" | "SUMMER" | "FALL";

export function currentSeason(): { season: Season; year: number } {
  return seasonOf(new Date());
}

/** A bound on the season's pages, so a season AniList misreports cannot spend the shared budget without end. */
const SEASON_MAX_PAGES = 6;

/** Every title of a season, page after page and each page cached, since its per-format counts must be the season's. */
export async function seasonalAnime(season: Season, year: number, isAdult?: boolean): Promise<MediaWithListStatus[]> {
  const seen = new Set<number>();
  const out: MediaWithListStatus[] = [];
  for (let page = 1; page <= SEASON_MAX_PAGES; page++) {
    const data = await gql<{
      Page: { pageInfo: { hasNextPage: boolean }; media: MediaWithListStatus[] };
    }>(SEASONAL_QUERY, { season, year, page, ...adultVars(isAdult), ...scoreFormatVar() }, { source: "seasonal", ttlSec: 6 * TTL.hour });
    // Popularity can move a title across a page edge between two requests, so one met twice is kept once.
    for (const m of data.Page.media) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return out;
}

// --- Search browse ------------------------------------------------------------

/** One aliased `Page` per section, so a medium's whole browse view is one request; a `Page` cannot 404. */
const ANIME_BROWSE_QUERY = `
query ($perPage: Int, $day: String, $thisYear: FuzzyDateInt, $gemScore: Int, $gemUsers: Int, $season: MediaSeason, $year: Int, $nextSeason: MediaSeason, $nextYear: Int, $isAdult: Boolean, $scoreFormat: ScoreFormat) {
  trending: Page(perPage: $perPage) {
    media(type: ANIME, sort: TRENDING_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  day: Page(perPage: $perPage) {
    media(type: ANIME, startDate_like: $day, startDate_lesser: $thisYear, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} startDate { year } }
  }
  season: Page(perPage: $perPage) {
    media(type: ANIME, season: $season, seasonYear: $year, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  nextSeason: Page(perPage: $perPage) {
    media(type: ANIME, season: $nextSeason, seasonYear: $nextYear, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  popular: Page(perPage: $perPage) {
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  gems: Page(perPage: 50) {
    media(type: ANIME, format_in: [TV, TV_SHORT, MOVIE, ONA, OVA], averageScore_greater: $gemScore, popularity_lesser: $gemUsers, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} relations { edges { relationType } } }
  }
  top: Page(perPage: 10) {
    media(type: ANIME, sort: SCORE_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} popularity startDate { year } }
  }
}`;

const MANGA_BROWSE_QUERY = `
query ($perPage: Int, $day: String, $thisYear: FuzzyDateInt, $gemScore: Int, $gemUsers: Int, $isAdult: Boolean, $scoreFormat: ScoreFormat) {
  trending: Page(perPage: $perPage) {
    media(type: MANGA, sort: TRENDING_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  day: Page(perPage: $perPage) {
    media(type: MANGA, startDate_like: $day, startDate_lesser: $thisYear, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} startDate { year } }
  }
  popular: Page(perPage: $perPage) {
    media(type: MANGA, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  manhwa: Page(perPage: $perPage) {
    media(type: MANGA, countryOfOrigin: "KR", sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} }
  }
  gems: Page(perPage: $perPage) {
    media(type: MANGA, averageScore_greater: $gemScore, popularity_lesser: $gemUsers, sort: POPULARITY_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} relations { edges { relationType } } }
  }
  top: Page(perPage: 10) {
    media(type: MANGA, sort: SCORE_DESC, isAdult: $isAdult) { ${MEDIA_FIELDS} popularity startDate { year } }
  }
}`;

/** A browse title; some sections carry more: how many list it, the year it started, what it is related to. */
export type BrowseMedia = MediaWithListStatus & {
  popularity?: number | null;
  startDate?: { year: number | null } | null;
  relations?: { edges: { relationType: string | null }[] | null } | null;
};

/** One medium's browse answer, a page per section under the section's own key. */
export type MediaBrowse = Partial<Record<MediaSectionKey, { media: BrowseMedia[] | null } | null>>;

export async function browseSections(type: MediaType, now: Period, perPage: number, today: Date, isAdult?: boolean): Promise<MediaBrowse> {
  return gql<MediaBrowse>(
    type === "ANIME" ? ANIME_BROWSE_QUERY : MANGA_BROWSE_QUERY,
    { ...browseVariables(type, now, perPage, today), ...adultVars(isAdult), ...scoreFormatVar() },
    { source: "browse", ttlSec: TTL.hour },
  );
}

// --- Airing calendar --------------------------------------------------------

/** A slim airing slice; `isAdult` and `genres` are for `isBlocked`, and paging goes by `hasNextPage`, never `total`. */
export const CALENDAR_QUERY = `
query ($gt: Int!, $lt: Int!, $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $gt, airingAt_lesser: $lt, sort: TIME) {
      id
      episode
      airingAt
      media {
        id
        type
        title { romaji english native }
        coverImage { large }
        format
        isAdult
        genres
      }
    }
  }
}`;

export interface AiringSlot {
  id: number;
  episode: number;
  airingAt: number;
  media: Pick<
    Media,
    "id" | "type" | "title" | "coverImage" | "format" | "isAdult" | "genres"
  >;
}

/** More pages than any real week needs — measured at 3 for ~120 airings. */
const CALENDAR_MAX_PAGES = 5;

/** Every airing in `[from, to)`, paged in turn until AniList or the cap says stop: bounded traversal, never a fan-out. */
export async function airingWeek(from: number, to: number): Promise<AiringSlot[]> {
  const out: AiringSlot[] = [];
  // Both bounds are exclusive on AniList, so the first second of the week needs the one before it.
  const range = { gt: from - 1, lt: to };
  for (let page = 1; page <= CALENDAR_MAX_PAGES; page++) {
    const data = await gql<{
      Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: AiringSlot[] };
    }>(CALENDAR_QUERY, { ...range, page }, { source: "calendar", ttlSec: to < Math.floor(Date.now() / 1000) ? TTL.day : 30 * TTL.minute });
    out.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return out;
}

// --- Sequels ----------------------------------------------------------------

/** One title's direct relations for the season-split card: one hop on demand, not the franchise page's BFS. */
export const SEQUELS_QUERY = `
query ($id: Int!) {
  Media(id: $id) {
    id
    relations {
      edges {
        relationType
        node {
          id
          title { romaji english native }
          coverImage { large }
          format
          episodes
          status
          isAdult
          genres
          startDate { year }
        }
      }
    }
  }
}`;

export interface SequelCandidate {
  id: number;
  title: MediaTitle;
  coverImage: { large: string | null };
  format: string | null;
  episodes: number | null;
  status: string | null;
  /** For `isBlocked` — relations take no `isAdult` argument. */
  isAdult: boolean | null;
  genres: string[] | null;
  startDate: { year: number | null } | null;
}

/** SEQUEL edges of `id`, oldest first — the natural "next season" order. */
export async function sequelsOf(id: number): Promise<SequelCandidate[]> {
  const data = await gql<{
    Media: {
      relations: {
        edges: { relationType: string | null; node: SequelCandidate | null }[];
      } | null;
    } | null;
  }>(SEQUELS_QUERY, { id }, { source: "sequels" });
  return (data.Media?.relations?.edges ?? [])
    .filter((e) => e.relationType === "SEQUEL" && e.node)
    .map((e) => e.node!)
    .sort((a, b) => (a.startDate?.year ?? 9999) - (b.startDate?.year ?? 9999));
}

// --- Media by id -----------------------------------------------------------

const MEDIA_BY_IDS_QUERY = `
query ($ids: [Int], $scoreFormat: ScoreFormat) {
  Page(perPage: 50) {
    media(id_in: $ids) {
      ${MEDIA_FIELDS}
    }
  }
}`;

/** Media for ids the list cache lacks (a manual match can point off the list); batched, no costly relations. */
export async function mediaByIds(ids: number[]): Promise<Media[]> {
  if (ids.length === 0) return [];
  // Sequential rather than `Promise.all`: the limiter in `anilist/client.rs` cannot see a burst it has not sent yet.
  const out: Media[] = [];
  for (const batch of chunk(ids)) {
    const page = await gql<{ Page: { media: Media[] } }>(MEDIA_BY_IDS_QUERY, {
      ids: batch,
      ...scoreFormatVar(),
    },
      { source: "mediaByIds", ttlSec: TTL.day },
    );
    out.push(...page.Page.media);
  }
  return out;
}

// --- Recommendations -------------------------------------------------------

// One request covers every seed: `id_in` batches them and each carries its own recommendation list.
const RECOMMENDATIONS_QUERY = `
query ($ids: [Int], $scoreFormat: ScoreFormat) {
  Page(perPage: 50) {
    media(id_in: $ids) {
      id
      recommendations(sort: RATING_DESC, perPage: 8) {
        nodes {
          rating
          userRating
          mediaRecommendation { ${MEDIA_FIELDS} }
        }
      }
    }
  }
}`;

export interface RawRecommendationNode {
  seedId: number;
  rating: number;
  /** RATE_UP | RATE_DOWN | NO_RATING — this viewer's own vote. */
  userRating: string | null;
  media: MediaWithListStatus;
}

/** Votes on one pairing, keyed on (seed, suggestion) because that is what an AniList recommendation is. */
const SAVE_RECOMMENDATION_MUTATION = `
mutation ($mediaId: Int, $mediaRecommendationId: Int, $rating: RecommendationRating) {
  SaveRecommendation(mediaId: $mediaId, mediaRecommendationId: $mediaRecommendationId, rating: $rating) {
    id
    rating
    userRating
  }
}`;

/** Answers with the pairing as AniList now counts it. */
export async function saveRecommendation(
  mediaId: number,
  mediaRecommendationId: number,
  rating: "RATE_UP" | "RATE_DOWN" | "NO_RATING",
): Promise<{ rating: number | null; userRating: string | null }> {
  const data = await gql<{ SaveRecommendation: { rating: number | null; userRating: string | null } }>(
    SAVE_RECOMMENDATION_MUTATION,
    { mediaId, mediaRecommendationId, rating },
  );
  return data.SaveRecommendation;
}

/** One title others recommend for another, with the votes on the pairing. */
export interface TitleRecommendation {
  rating: number | null;
  userRating: string | null;
  /** Null once the recommended title is deleted. */
  mediaRecommendation: {
    id: number;
    type: MediaType;
    title: Media["title"];
    coverImage: { large: string | null };
    format: string | null;
    startDate: { year: number | null } | null;
    averageScore: number | null;
    isAdult: boolean;
    genres: string[];
  } | null;
}

export interface RecommendationPage {
  pageInfo: { currentPage: number | null; hasNextPage: boolean | null };
  nodes: TitleRecommendation[];
}

const TITLE_RECOMMENDATION = `
        rating
        userRating
        mediaRecommendation {
          id
          type
          title { romaji english native }
          coverImage { large }
          format
          startDate { year }
          averageScore: weightedScore
          isAdult
          genres
        }`;

const TITLE_RECOMMENDATIONS_QUERY = `
query ($id: Int!, $page: Int) {
  Media(id: $id) {
    recommendations(sort: [RATING_DESC, ID], page: $page, perPage: 25) {
      pageInfo { currentPage hasNextPage }
      nodes {${TITLE_RECOMMENDATION}
      }
    }
  }
}`;

/** A title's recommendations past the few its page carries. */
export async function mediaRecommendations(mediaId: number, page: number): Promise<RecommendationPage> {
  const data = await gql<{ Media: { recommendations: RecommendationPage } }>(
    TITLE_RECOMMENDATIONS_QUERY,
    { id: mediaId, page },
    { source: "recommendations", ttlSec: 6 * TTL.hour },
  );
  return data.Media.recommendations;
}

/** Recommendations for a batch of media, each paired with the seed that produced it; `lib/recommend.ts` ranks them. */
export async function recommendationsFor(
  ids: number[],
): Promise<RawRecommendationNode[]> {
  if (ids.length === 0) return [];
  const data = await gql<{
    Page: {
      media: {
        id: number;
        recommendations: {
          nodes: {
            rating: number | null;
            userRating: string | null;
            mediaRecommendation: MediaWithListStatus | null;
          }[];
        } | null;
      }[];
    };
  }>(RECOMMENDATIONS_QUERY, { ids, ...scoreFormatVar() }, { source: "recommendations", ttlSec: 6 * TTL.hour });

  const out: RawRecommendationNode[] = [];
  for (const seed of data.Page.media ?? []) {
    for (const node of seed.recommendations?.nodes ?? []) {
      // A recommendation whose target was deleted comes back as null.
      if (!node.mediaRecommendation) continue;
      out.push({
        seedId: seed.id,
        rating: node.rating ?? 0,
        userRating: node.userRating ?? null,
        media: node.mediaRecommendation,
      });
    }
  }
  return out;
}

// The extra selections stay out of MEDIA_FIELDS: search and seasonal share it and would carry them as dead weight.
const DETAIL_QUERY = `
query ($id: Int!, $scoreFormat: ScoreFormat) {
  Media(id: $id) {
    ${MEDIA_FIELDS}
    coverImage { extraLarge color }
    bannerImage
    description
    duration
    meanScore
    popularity
    favourites
    # Whether this viewer has favourited it, and whether they are allowed to.
    # The favourites field above is the global count — a different thing.
    # (No backticks in here: this is inside a JS template literal.)
    isFavourite
    isFavouriteBlocked
    hashtag
    source
    countryOfOrigin
    startDate { year month day }
    endDate { year month day }
    trailer { id site thumbnail }
    # The community's own numbers: where scores land and which shelves the
    # title sits on. Labels are composed from type/season/year client-side —
    # the API's "context" strings are English-only prose.
    rankings { rank type year season allTime }
    stats {
      scoreDistribution { score amount }
      statusDistribution { status amount }
    }
    studios { edges { isMain node { id name } } }
    tags { name description rank isMediaSpoiler isGeneralSpoiler }
    isReviewBlocked
    externalLinks { id site url type color language notes isDisabled }
    relations {
      edges {
        relationType(version: 3)
        node {
          id
          type
          title { romaji english native }
          coverImage { large }
          bannerImage
          format
          isAdult
          genres
        }
      }
    }
    recommendations(sort: [RATING_DESC, ID], page: 1, perPage: 8) {
      pageInfo { currentPage hasNextPage }
      nodes {${TITLE_RECOMMENDATION}
      }
    }
  }
}`;

export interface MediaTag {
  name: string;
  /** AniList's own words, in English only. */
  description: string | null;
  rank: number | null;
  isMediaSpoiler: boolean | null;
  isGeneralSpoiler: boolean | null;
}

export interface ExternalLink {
  id: number;
  site: string;
  url: string;
  /** SOCIAL | INFO | STREAMING */
  type: string | null;
  color: string | null;
  /** AniList's English name of the language the page is in, when it says so. */
  language: string | null;
  /** A short remark such as the channel's name. */
  notes: string | null;
  isDisabled: boolean | null;
}

export interface MediaDetail extends MediaWithListStatus {
  /** `color` is AniList's dominant cover colour, the wash a title without any banner gets. */
  coverImage: { large: string | null; extraLarge?: string | null; color: string | null };
  description: string | null;
  duration: number | null;
  meanScore: number | null;
  popularity: number | null;
  /** The global count. `isFavourite` below is this viewer's own flag. */
  favourites: number | null;
  isFavourite: boolean | null;
  /** AniList refuses the toggle for some entries; the button says so. */
  isFavouriteBlocked: boolean | null;
  /** AniList takes no new reviews for this title. */
  isReviewBlocked: boolean | null;
  hashtag: string | null;
  source: string | null;
  countryOfOrigin: string | null;
  startDate: FuzzyDate | null;
  endDate: FuzzyDate | null;
  trailer: { id: string; site: string; thumbnail: string | null } | null;
  rankings: {
    rank: number;
    /** RATED | POPULAR */
    type: string;
    year: number | null;
    season: string | null;
    allTime: boolean | null;
  }[];
  stats: {
    scoreDistribution: { score: number; amount: number }[] | null;
    statusDistribution: { status: string; amount: number }[] | null;
  } | null;
  studios: { edges: { isMain: boolean; node: { id: number; name: string } }[] };
  tags: MediaTag[];
  externalLinks: ExternalLink[];
  mediaListEntry: ListEntryStub | null;
  relations: {
    edges: {
      relationType: string;
      node: {
        id: number;
        type: "ANIME" | "MANGA";
        title: Media["title"];
        coverImage: { large: string | null };
        bannerImage: string | null;
        format: string | null;
        isAdult: boolean;
        genres: string[];
      };
    }[];
  };
  /** The first few, by votes. */
  recommendations: RecommendationPage;
}

/** Deliberately not on `DETAIL_QUERY`: the episode list multiplies the payload for a section most visits never open. */
const EPISODES_QUERY = `
query ($id: Int!) {
  Media(id: $id) {
    streamingEpisodes { title thumbnail url site }
  }
}`;

export interface StreamingEpisode {
  title: string | null;
  thumbnail: string | null;
  url: string | null;
  site: string | null;
}

export async function streamingEpisodes(id: number): Promise<StreamingEpisode[]> {
  const data = await gql<{ Media: { streamingEpisodes: StreamingEpisode[] | null } }>(
    EPISODES_QUERY,
    { id },
    { source: "episodes", ttlSec: TTL.week },
  );
  return data.Media.streamingEpisodes ?? [];
}

/** One `$page` drives both edge lists, one request per click; `pageInfo.total` is the capped sentinel, never read. */
const CAST_QUERY = `
query ($id: Int!, $page: Int, $language: StaffLanguage) {
  Media(id: $id) {
    characters(page: $page, perPage: 12, sort: [ROLE, RELEVANCE, ID]) {
      pageInfo { hasNextPage }
      edges {
        role
        node { id name { ${PERSON_NAME} } image { medium } }
        voiceActors(language: $language, sort: RELEVANCE) {
          id
          name { ${PERSON_NAME} }
          image { medium }
        }
        # Every language's names and portraits would be four times the answer, so only the languages are named.
        voices: voiceActors(sort: RELEVANCE) { languageV2 }
      }
    }
    staff(page: $page, perPage: 12, sort: RELEVANCE) {
      pageInfo { hasNextPage }
      edges { role node { id name { ${PERSON_NAME} } image { medium } } }
    }
  }
}`;

export interface CastPerson {
  id: number;
  name: PersonNameParts;
  image: { medium: string | null };
}

export interface CastPage {
  characters: {
    /** MAIN | SUPPORTING | BACKGROUND */
    role: string | null;
    node: CastPerson;
    voiceActors: CastPerson[];
  }[];
  staff: {
    /** Free text from AniList ("Director", "Original Creator", …). */
    role: string | null;
    node: CastPerson;
  }[];
  /** AniList's English names of the languages this page's characters have a voice in. */
  languages: string[];
  hasMoreCharacters: boolean;
  hasMoreStaff: boolean;
}

export async function mediaCast(id: number, page: number, language: VoiceLanguage): Promise<CastPage> {
  const data = await gql<{
    Media: {
      characters: {
        pageInfo: { hasNextPage: boolean | null };
        edges: {
          role: string | null;
          node: CastPerson;
          voiceActors: CastPerson[] | null;
          voices: { languageV2: string | null }[] | null;
        }[];
      };
      staff: {
        pageInfo: { hasNextPage: boolean | null };
        edges: CastPage["staff"];
      };
    };
  }>(CAST_QUERY, { id, page, language }, { source: "cast", ttlSec: TTL.week });
  const edges = data.Media.characters.edges ?? [];
  return {
    characters: edges.map((e) => ({ role: e.role, node: e.node, voiceActors: e.voiceActors ?? [] })),
    languages: [...new Set(edges.flatMap((e) => (e.voices ?? []).flatMap((v) => v.languageV2 ?? [])))],
    staff: data.Media.staff.edges ?? [],
    hasMoreCharacters: data.Media.characters.pageInfo.hasNextPage === true,
    hasMoreStaff: data.Media.staff.pageInfo.hasNextPage === true,
  };
}

/** Three curves in one request: the recent days, and the mean and the viewers as each of the newest 50 episodes aired. */
const TRENDS_QUERY = `
query ($id: Int!) {
  days: Page(perPage: 25) {
    mediaTrends(mediaId: $id, sort: DATE_DESC) { date trending }
  }
  episodes: Page(perPage: 50) {
    pageInfo { hasNextPage }
    mediaTrends(mediaId: $id, releasing: true, sort: EPISODE_DESC) { episode averageScore: weightedScore inProgress }
  }
}`;

export interface MediaTrendPoint {
  /** Unix seconds. */
  date: number;
  trending: number;
}

export interface MediaTrends {
  /** Oldest first, as the chart reads. */
  days: MediaTrendPoint[];
  /** Newest first, as AniList sends them; a manga's rows name no episode. */
  episodes: EpisodeTrend[];
  moreEpisodes: boolean;
}

export async function mediaTrends(id: number): Promise<MediaTrends> {
  const data = await gql<{
    days: { mediaTrends: MediaTrendPoint[] | null };
    episodes: { pageInfo: { hasNextPage: boolean | null }; mediaTrends: EpisodeTrend[] | null };
  }>(TRENDS_QUERY, { id }, { source: "trends", ttlSec: TTL.hour });
  const episodes = data.episodes.mediaTrends ?? [];
  return {
    days: [...(data.days.mediaTrends ?? [])].reverse(),
    episodes,
    // The rows without an episode sort last, so one of them means every episode is here.
    moreEpisodes: data.episodes.pageInfo.hasNextPage === true && episodes.every((e) => e.episode !== null),
  };
}

export async function animeDetail(id: number) {
  const data = await gql<{ Media: MediaDetail }>(DETAIL_QUERY, {
    id,
    ...scoreFormatVar(),
  },
    { source: "mediaDetail", ttlSec: 30 * TTL.minute, mediaId: id },
  );
  return data.Media;
}

// --- User statistics (Statistics tab) --------------------------------------

/** A ranked category row (genre/tag/voice actor/studio/staff). */
export interface StatEntry {
  count: number;
  meanScore: number;
  /** Watch time in minutes (anime); 0 for manga. */
  minutesWatched: number;
  /** Chapters read (manga); 0 for anime. */
  chaptersRead: number;
  /** Display name resolved per category by `entryLabel` in `RankedList`. */
  genre?: string;
  tag?: { id: number; name: string };
  voiceActor?: NamedPerson;
  studio?: { id: number; name: string };
  staff?: NamedPerson;
}

export interface NamedPerson {
  id: number;
  name: PersonNameParts;
  /** `medium`, not `large`: the only consumer is a small circle in the statistics rows, and "Show all" mounts dozens. */
  image: { medium: string | null } | null;
}

export interface Distribution {
  count: number;
  meanScore?: number;
  format?: string;
  status?: string;
  score?: number;
  releaseYear?: number;
  startYear?: number;
  /** Episode or chapter count bucket, as AniList spells it: "1", "13-26", … */
  length?: string;
  /** ISO country code of origin — JP, KR, CN, TW. */
  country?: string;
}

interface CommonStats {
  count: number;
  meanScore: number;
  standardDeviation: number;
  genres: StatEntry[];
  tags: StatEntry[];
  staff: StatEntry[];
  formats: Distribution[];
  statuses: Distribution[];
  scores: Distribution[];
  releaseYears: Distribution[];
  startYears: Distribution[];
  lengths: Distribution[];
  countries: Distribution[];
}

export interface AnimeStats extends CommonStats {
  minutesWatched: number;
  episodesWatched: number;
  voiceActors: StatEntry[];
  studios: StatEntry[];
}

export interface MangaStats extends CommonStats {
  chaptersRead: number;
  volumesRead: number;
}

export interface UserStats {
  id: number;
  name: string;
  /** AniList's own per-day activity record. Null on an account with none. */
  stats: { activityHistory: ActivityHistoryDay[] | null } | null;
  statistics: { anime: AnimeStats; manga: MangaStats };
}

// Shared fields on every ranked row; both time metrics are requested so one TS shape covers anime and manga.
const STAT_ROW = "count meanScore minutesWatched chaptersRead";

const USER_STATS_QUERY = `
query ($id: Int!) {
  User(id: $id) {
    id
    name
    # AniList's own record of when the account was active, per day. Karasu used
    # to derive a heatmap from list start/completion dates instead, which can
    # only ever see two events per entry and skips every fuzzy date that has no
    # month. This is the real thing, and it is two scalars on a request the
    # statistics screen already makes.
    stats { activityHistory { date amount } }
    statistics {
      anime {
        count
        meanScore
        standardDeviation
        minutesWatched
        episodesWatched
        genres(sort: COUNT_DESC) { genre ${STAT_ROW} }
        tags(sort: COUNT_DESC) { tag { id name } ${STAT_ROW} }
        voiceActors(sort: COUNT_DESC) { voiceActor { id name { ${PERSON_NAME} } image { medium } } ${STAT_ROW} }
        studios(sort: COUNT_DESC) { studio { id name } ${STAT_ROW} }
        staff(sort: COUNT_DESC) { staff { id name { ${PERSON_NAME} } image { medium } } ${STAT_ROW} }
        formats { format count meanScore }
        statuses { status count meanScore }
        scores(sort: MEAN_SCORE) { score count }
        releaseYears(sort: ID_DESC) { releaseYear count }
        startYears(sort: ID) { startYear count meanScore }
        lengths { length count meanScore }
        countries(sort: COUNT_DESC) { country count }
      }
      manga {
        count
        meanScore
        standardDeviation
        chaptersRead
        volumesRead
        genres(sort: COUNT_DESC) { genre ${STAT_ROW} }
        tags(sort: COUNT_DESC) { tag { id name } ${STAT_ROW} }
        staff(sort: COUNT_DESC) { staff { id name { ${PERSON_NAME} } image { medium } } ${STAT_ROW} }
        formats { format count meanScore }
        statuses { status count meanScore }
        scores(sort: MEAN_SCORE) { score count }
        releaseYears(sort: ID_DESC) { releaseYear count }
        startYears(sort: ID) { startYear count meanScore }
        lengths { length count meanScore }
        countries(sort: COUNT_DESC) { country count }
      }
    }
  }
}`;

/** One day of AniList's own activity record. `date` is unix seconds, UTC. */
export interface ActivityHistoryDay {
  date: number;
  amount: number;
}

/** Everything the statistics screen reads, normalized here because AniList mixes two score scales. */
export async function userStatistics(
  userId: number,
  format: ScoreFormat,
): Promise<UserStats> {
  const data = await gql<{ User: UserStats }>(USER_STATS_QUERY, { id: userId }, { source: "userStats", ttlSec: TTL.hour });
  const { anime, manga } = data.User.statistics;
  return {
    ...data.User,
    statistics: {
      anime: normalizeStatsBlock(anime, format),
      manga: normalizeStatsBlock(manga, format),
    },
  };
}

/** Every listed title's tags, which the list leaves out for their weight: asked for once a tag is opened. */
export const LIST_TAGS_QUERY = `
query ($userId: Int!, $type: MediaType!) {
  MediaListCollection(userId: $userId, type: $type) {
    lists { isCustomList entries { media { id tags { name rank } } } }
  }
}`;

export async function listTags(userId: number, type: MediaType): Promise<TaggedMedia[]> {
  const data = await gql<{ MediaListCollection: { lists: { isCustomList: boolean; entries: { media: TaggedMedia }[] }[] } | null }>(
    LIST_TAGS_QUERY,
    { userId, type },
    { source: "listTags" },
  );
  return (data.MediaListCollection?.lists ?? []).filter((l) => !l.isCustomList).flatMap((l) => l.entries.map((e) => e.media));
}

// --- Yearly wrap-up --------------------------------------------------------

export interface WrappedEntry {
  mediaId: number;
  progress: number;
  score: number;
  year: number | null;
  duration: number | null;
  genres: string[];
  isAdult: boolean;
  /** The *broadcast* season, as opposed to `year`, which is the completion year. */
  season: Season | null;
  seasonYear: number | null;
  title: MediaTitle;
}

// --- MAL import resolution -------------------------------------------------

/** One chunk of MAL ids per call so the import can show progress; no `mediaListEntry`, local mode has no account. */
export const MAL_RESOLVE_QUERY = `
query ($idMal: [Int], $type: MediaType!, $page: Int) {
  Page(page: $page, perPage: 50) {
    media(idMal_in: $idMal, type: $type) {
      id
      idMal
      type
      title { romaji english native }
      coverImage { large }
      episodes
      chapters
      volumes
      duration
      format
      countryOfOrigin
      status
      season
      seasonYear
      averageScore: weightedScore
      genres
      synonyms
      isAdult
      nextAiringEpisode { episode airingAt }
    }
  }
}`;

/** One chunk of ids; ids AniList has never heard of do not come back, and the caller counts them as unmatched. */
export async function resolveMalChunk(
  idsMal: number[],
  type: MediaType,
): Promise<Media[]> {
  if (idsMal.length === 0) return [];
  const data = await gql<{ Page: { media: Media[] } }>(MAL_RESOLVE_QUERY, {
    idMal: idsMal.slice(0, 50),
    type,
    page: 1,
  },
    { source: "malResolve" },
  );
  return data.Page.media ?? [];
}
