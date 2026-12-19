import type { BulkPatch } from "@/api/anilist";
import type { FuzzyDate, Media, MediaListEntry, MediaListGroup, SaveEntryInput } from "@/api/types";

/** The fields a backup is compared by; custom lists and category scores stay as they are. */
const FIELDS = ["status", "progress", "progressVolumes", "score", "repeat", "startedAt", "completedAt", "notes", "private", "hiddenFromStatusLists"] as const;
export type RestoreField = (typeof FIELDS)[number];
type Value = string | number | boolean | FuzzyDate;

/** One title that is not as the backup has it, and the write that would take it back there. */
export interface Difference {
  mediaId: number;
  /** The list entry's own id; null when the title is no longer on the list. */
  id: number | null;
  media: Media;
  patch: SaveEntryInput;
  /** Field by field, for the eye; empty for a title that is gone, which comes back whole. */
  changes: { field: RestoreField; now: Value; old: Value }[];
}

/** Entries one bulk request takes, as the backend chunks them. */
const PER_REQUEST = 50;
const NO_DATE: FuzzyDate = { year: null, month: null, day: null };

/** One field in the form the save path takes, with every spelling of "nothing" made the same. */
function read(entry: MediaListEntry, field: RestoreField): Value {
  const value = entry[field];
  if (field === "notes") return value ?? "";
  if (field === "startedAt" || field === "completedAt") {
    const date = value as FuzzyDate | null | undefined;
    return date?.year ? { year: date.year, month: date.month, day: date.day } : NO_DATE;
  }
  if (field === "private" || field === "hiddenFromStatusLists") return value === true;
  return (value ?? 0) as Value;
}

const same = (a: Value, b: Value) => (typeof a === "object" ? JSON.stringify(a) === JSON.stringify(b) : a === b);
const empty = (v: Value) => v === "" || v === 0 || v === false || (typeof v === "object" && !v.year);

const byMedia = (groups: MediaListGroup[]) => new Map(groups.flatMap((g) => g.entries.map((e) => [e.mediaId, e] as const)));

/** What the list would have to change to be the backup again, the latest change first; titles added since are left alone. */
export function diffLists(old: MediaListGroup[], now: MediaListGroup[], sameScores: boolean): Difference[] {
  const present = byMedia(now);
  const fields = sameScores ? FIELDS : FIELDS.filter((f) => f !== "score");
  const found: { at: number; difference: Difference }[] = [];
  for (const before of byMedia(old).values()) {
    const entry = present.get(before.mediaId);
    const changes = entry
      ? fields.map((field) => ({ field, now: read(entry, field), old: read(before, field) })).filter((c) => !same(c.now, c.old))
      : [];
    if (entry && changes.length === 0) continue;
    const back = entry ? changes : fields.map((field) => ({ field, old: read(before, field) })).filter((c) => !empty(c.old));
    const patch = { mediaId: before.mediaId, ...Object.fromEntries(back.map((c) => [c.field, c.old])) } as SaveEntryInput;
    found.push({
      // A title that is gone has no change date of its own, and is the one most likely looked for.
      at: entry?.updatedAt ?? Infinity,
      difference: { mediaId: before.mediaId, id: entry?.id ?? null, media: before.media, patch, changes },
    });
  }
  return found.sort((a, b) => (a.at === b.at ? 0 : b.at - a.at)).map((f) => f.difference);
}

/** A bulk edit adds nothing, carries no notes, and reads an empty score or date as one to leave alone. */
const needsOwnRequest = (d: Difference) =>
  d.changes.some((c) => c.field === "notes" || (empty(c.old) && (c.field === "score" || typeof c.old === "object")));

export interface RestorePlan {
  bulk: { patch: BulkPatch; entries: { id: number; mediaId: number }[] }[];
  single: Difference[];
  requests: number;
}

/** The chosen titles as the fewest writes: everything going back to the same values travels together. */
export function restorePlan(chosen: Difference[]): RestorePlan {
  const groups = new Map<string, RestorePlan["bulk"][number]>();
  const single: Difference[] = [];
  for (const d of chosen) {
    if (d.id === null || needsOwnRequest(d)) {
      single.push(d);
      continue;
    }
    const { mediaId, ...patch } = d.patch;
    const key = JSON.stringify(patch);
    const group = groups.get(key) ?? { patch: patch as BulkPatch, entries: [] };
    group.entries.push({ id: d.id, mediaId });
    groups.set(key, group);
  }
  const bulk = [...groups.values()];
  return { bulk, single, requests: single.length + bulk.reduce((n, g) => n + Math.ceil(g.entries.length / PER_REQUEST), 0) };
}
