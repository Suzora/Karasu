import type { FuzzyDate, MediaListEntry } from "@/api/types";
import { SORT_DEFAULT_DIR, type SortDir, type SortKey } from "@/lib/listFilters";

// One collator, since localeCompare builds a fresh one per call; default options keep the ordering it gave.
const COLLATOR = new Intl.Collator();

/** A day as one comparable number; a missing month or day reads as zero, a missing year as no date at all. */
function dayNumber(date: FuzzyDate | null | undefined): number | null {
  return date?.year ? date.year * 10000 + (date.month ?? 0) * 100 + (date.day ?? 0) : null;
}

/** The whole title's extent: an anime's running time in minutes, a manga's chapters, null while either is unknown. */
function lengthOf({ media }: MediaListEntry): number | null {
  if (media.type === "MANGA") return media.chapters || null;
  return media.episodes && media.duration ? media.episodes * media.duration : null;
}

/** What an entry is ordered by where it may have no such value; zero and null both mean none. */
function optionalValue(entry: MediaListEntry, sort: SortKey): number | null {
  switch (sort) {
    case "added":
      return entry.createdAt || null;
    case "started":
      return dayNumber(entry.startedAt);
    case "finished":
      return dayNumber(entry.completedAt);
    case "community":
      return entry.media.averageScore || null;
    case "length":
      return lengthOf(entry);
    default:
      return null;
  }
}

/** The comparison behind a list's order; `titleOf` is the title as shown, which the caller has at hand already. */
export function entryOrder(sort: SortKey, dir: SortDir, titleOf: (e: MediaListEntry) => string): (a: MediaListEntry, b: MediaListEntry) => number {
  // Each comparison is its key's default order, so a flipped direction negates it.
  const flip = dir === SORT_DEFAULT_DIR[sort] ? 1 : -1;
  switch (sort) {
    case "title":
      return (a, b) => COLLATOR.compare(titleOf(a), titleOf(b)) * flip;
    case "score":
      return (a, b) => (b.score - a.score) * flip;
    case "progress":
      return (a, b) => (b.progress - a.progress) * flip;
    case "updated":
      return (a, b) => (b.updatedAt - a.updatedAt) * flip;
    default:
      return (a, b) => {
        const x = optionalValue(a, sort);
        const y = optionalValue(b, sort);
        // An entry without the value stands last whichever way the rest runs, or turning the order would lead with it.
        if (x === null || y === null) return Number(x === null) - Number(y === null);
        return (y - x) * flip;
      };
  }
}

export function sortEntries(list: MediaListEntry[], sort: SortKey, dir: SortDir, titleOf: (e: MediaListEntry) => string): MediaListEntry[] {
  return [...list].sort(entryOrder(sort, dir, titleOf));
}
