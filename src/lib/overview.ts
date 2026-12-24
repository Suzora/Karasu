import { maxProgress, type MediaListEntry, type MediaListStatus, type MediaType } from "@/api/types";
import { fromList } from "@/lib/calendar";

/** Every decision the Overview makes, pure and tested, so its components only draw what these return. */

export const WEEK_SECS = 7 * 24 * 3600;
export const STRIP_SECS = 48 * 3600;
/** Past this many episodes a row of ticks stops being readable, and the card draws a bar instead. */
export const TICK_LIMIT = 40;

export type GreetingKey =
  | "dashboard.greetMorning"
  | "dashboard.greetDay"
  | "dashboard.greetEvening"
  | "dashboard.greetMorningPlain"
  | "dashboard.greetDayPlain"
  | "dashboard.greetEveningPlain";

/** The greeting for the hour; `named` false for a local profile, which has no account name to greet. */
export function greetingKey(hour: number, named = true): GreetingKey {
  if (hour < 11) return named ? "dashboard.greetMorning" : "dashboard.greetMorningPlain";
  if (hour < 18) return named ? "dashboard.greetDay" : "dashboard.greetDayPlain";
  return named ? "dashboard.greetEvening" : "dashboard.greetEveningPlain";
}

const watching = (e: MediaListEntry) => e.status === "CURRENT" || e.status === "REPEATING";

/** Watching and rewatching from both lists, the most recent edit first; the component cuts it to one row. */
export function continueRow(anime: MediaListEntry[], manga: MediaListEntry[]): { entry: MediaListEntry; type: MediaType }[] {
  return [
    ...anime.filter(watching).map((entry) => ({ entry, type: "ANIME" as const })),
    ...manga.filter(watching).map((entry) => ({ entry, type: "MANGA" as const })),
  ].sort((a, b) => b.entry.updatedAt - a.entry.updatedAt);
}

export interface CatchUp {
  entry: MediaListEntry;
  /** The episodes out so far, by AniList's schedule. */
  aired: number;
  behind: number;
  next: number;
}

/** The episodes out so far, or null when AniList says neither what comes next nor, for a running title, what came last. */
function airedSoFar({ nextAiringEpisode: next, previousAiringEpisode: last, status }: MediaListEntry["media"], now: number): number | null {
  if (next) return next.airingAt <= now ? next.episode : next.episode - 1;
  return status === "RELEASING" ? (last?.episode ?? null) : null;
}

/** Airing anime being watched with aired episodes left unwatched, the most recently touched first; the rest drop out. */
export function catchUp(anime: MediaListEntry[], now: number): CatchUp[] {
  return anime
    .flatMap((entry) => {
      const scheduled = airedSoFar(entry.media, now);
      if (!watching(entry) || scheduled === null) return [];
      const aired = entry.media.episodes ? Math.min(scheduled, entry.media.episodes) : scheduled;
      const behind = aired - entry.progress;
      return behind > 0 ? [{ entry, aired, behind, next: entry.progress + 1 }] : [];
    })
    .sort((a, b) => b.entry.updatedAt - a.entry.updatedAt);
}

/** The phone pager's current page from its scroll offset; `pageWidth` is the step from one page to the next. */
export function pagerIndex(scrollLeft: number, pageWidth: number, count: number): number {
  if (pageWidth <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / pageWidth)));
}

export function progressShare(done: number, total: number | null): number {
  if (!total) return 0;
  return Math.min(1, Math.max(0, done / total));
}

export type ProgressMarks = { kind: "ticks"; total: number; done: number } | { kind: "bar"; share: number };

export function progressMarks(done: number, total: number | null): ProgressMarks {
  if (total && total <= TICK_LIMIT) return { kind: "ticks", total, done };
  return { kind: "bar", share: progressShare(done, total) };
}

/** A spine's height in percent of the shelf: decoration that never changes between renders, not data. */
export function spineHeight(mediaId: number, index: number): number {
  return 66 + ((mediaId * 7 + index * 13) % 30);
}

export function shelfStatuses(): MediaListStatus[] {
  return ["CURRENT", "REPEATING", "PLANNING", "COMPLETED", "PAUSED", "DROPPED"];
}

/** Local midnight of today and the seven days after it, built from the calendar so a clock change keeps every date. */
export function weekBounds(now: Date): { dayStarts: number[]; weekEnd: number } {
  const dayStarts = Array.from({ length: 8 }, (_, i) => Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i).getTime() / 1000));
  return { dayStarts, weekEnd: dayStarts[7] };
}

/** The next episodes of what is being watched or planned, soonest first; the week as a grid is the calendar's. */
export function comingUp(anime: MediaListEntry[], now: number, limit = 6): MediaListEntry[] {
  return anime
    .filter((e) => {
      const at = e.media.nextAiringEpisode?.airingAt;
      if (at == null) return false;
      if (watching(e)) return at > now;
      return e.status === "PLANNING" && at > now;
    })
    .sort((a, b) => a.media.nextAiringEpisode!.airingAt - b.media.nextAiringEpisode!.airingAt)
    .slice(0, limit);
}

/** The banner's strip: what airs within the next 48 hours, each at its place along the strip. */
export function stripItems(anime: MediaListEntry[], now: number): { entry: MediaListEntry; offset: number }[] {
  return anime
    .filter((e) => watching(e) || e.status === "PLANNING")
    .flatMap((entry) => {
      const at = entry.media.nextAiringEpisode?.airingAt;
      if (at == null || at <= now || at > now + STRIP_SECS) return [];
      return [{ entry, offset: (at - now) / STRIP_SECS }];
    })
    .sort((a, b) => a.offset - b.offset);
}

/** The banner's data line: how many episodes this week holds and when the next one airs. */
export function weekLine(anime: MediaListEntry[], now: number, weekEnd = now + WEEK_SECS): { count: number; nextAt: number | null } {
  const week = fromList(anime, now, weekEnd - 1);
  return { count: week.length, nextAt: week[0]?.airingAt ?? null };
}

export interface OverviewFigures {
  anime: number;
  manga: number;
  episodes: number;
  chapters: number;
  days: number;
  meanScore: number | null;
  running: { anime: { done: number; all: number }; manga: { done: number; all: number } };
}

const unique = (l: MediaListEntry[]) => [...new Map(l.map((e) => [e.mediaId, e])).values()];

function running(l: MediaListEntry[]): { done: number; all: number } {
  const current = l.filter((e) => e.status === "CURRENT" && maxProgress(e.media));
  return {
    done: current.reduce((s, e) => s + e.progress, 0),
    all: current.reduce((s, e) => s + (maxProgress(e.media) ?? 0), 0),
  };
}

export function overviewFigures(animeList: MediaListEntry[], mangaList: MediaListEntry[]): OverviewFigures {
  const anime = unique(animeList);
  const manga = unique(mangaList);
  const scored = anime.filter((e) => e.score > 0);
  return {
    anime: anime.length,
    manga: manga.length,
    episodes: anime.reduce((s, e) => s + e.progress, 0),
    chapters: manga.reduce((s, e) => s + e.progress, 0),
    days: anime.reduce((s, e) => s + e.progress * (e.media.duration ?? 24), 0) / 1440,
    meanScore: scored.length ? scored.reduce((s, e) => s + e.score, 0) / scored.length : null,
    running: { anime: running(anime), manga: running(manga) },
  };
}

/** The banner's title for this visit: any of the season's allowed titles but the one shown last time. */
export function pickHero<T extends { id: number }>(pool: T[], lastId: number | null, rand: number): T | null {
  const from = pool.length > 1 ? pool.filter((m) => m.id !== lastId) : pool;
  return from[Math.min(from.length - 1, Math.floor(rand * from.length))] ?? null;
}
