import { maxProgress, type MediaListEntry } from "@/api/types";

/** What a list could use a look at, group by group; an entry may sit in two, and `total` counts it once. */
export interface ListHealth {
  /** Seen to the last episode and still being watched. */
  finished: MediaListEntry[];
  unscored: MediaListEntry[];
  undated: MediaListEntry[];
  /** Being watched, and untouched for a year; the longest wait first. */
  stale: MediaListEntry[];
  total: number;
}

const YEAR_SECS = 365 * 86_400;

/** Reads the list the app already holds; it names what is missing and never guesses what belongs there. */
export function listHealth(entries: MediaListEntry[], nowSecs = Date.now() / 1000): ListHealth {
  const done = entries.filter((e) => e.status === "COMPLETED");
  const watching = entries.filter((e) => e.status === "CURRENT");
  // Exactly the last one, so completing it leaves the progress as it is; only a manga's volumes may be filled.
  const atEnd = (e: MediaListEntry) => {
    const max = maxProgress(e.media);
    return max !== null && max > 0 && e.progress === max;
  };
  const finished = watching.filter(atEnd);
  const unscored = done.filter((e) => e.score <= 0);
  const undated = done.filter((e) => !e.completedAt?.year);
  const stale = watching
    .filter((e) => !atEnd(e) && e.updatedAt > 0 && nowSecs - e.updatedAt > YEAR_SECS)
    .sort((a, b) => a.updatedAt - b.updatedAt);
  const total = new Set([...finished, ...unscored, ...undated, ...stale].map((e) => e.mediaId)).size;
  return { finished, unscored, undated, stale, total };
}
