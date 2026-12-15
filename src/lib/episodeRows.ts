import type { StreamingEpisode } from "@/api/queries";

/** One line of a title's episode list. */
export interface EpisodeRow {
  number: number | null;
  name: string;
  url: string | null;
  site: string | null;
  /** Covered by the viewer's progress, and only where the numbers can be trusted. */
  seen: boolean;
}

/** What the page knows about the title, to judge whether AniList's list is this season's. */
export interface EpisodeContext {
  progress: number;
  total: number | null;
  airing: boolean;
  /** The next episode to air, so the one before it is the newest out. */
  nextEpisode: number | null;
}

const NUMBERED = /^Episode\s+(\d+)\s*(?:[-\u2013\u2014:]\s*(.+))?$/i;

/** Whether the numbers are this title's own: one to the count without a gap, and the count what is out. */
function numbersFit(numbers: (number | null)[], { total, airing, nextEpisode }: EpisodeContext): boolean {
  const count = numbers.length;
  const own = new Set(numbers);
  if (own.size !== count || !numbers.every((n) => n !== null && n >= 1 && n <= count)) return false;
  if (!airing) return count === total;
  const out = nextEpisode !== null ? nextEpisode - 1 : total;
  return out !== null && count <= out;
}

/** AniList's episodes as rows, an airing title's newest first; a list that may be another season's marks nothing. */
export function episodeRows(list: readonly StreamingEpisode[], context: EpisodeContext): EpisodeRow[] {
  const rows = list.map((ep): EpisodeRow => {
    const title = ep.title?.trim() ?? "";
    const match = NUMBERED.exec(title);
    return { number: match ? Number(match[1]) : null, name: match?.[2] ?? title, url: ep.url, site: ep.site, seen: false };
  });
  const numbers = rows.map((r) => r.number);
  if (numbersFit(numbers, context)) for (const row of rows) row.seen = row.number !== null && row.number <= context.progress;
  if (context.airing && !numbers.includes(null)) rows.sort((a, b) => b.number! - a.number!);
  return rows;
}
