import type { MediaListEntry } from "@/api/types";
import { scoreStep } from "@/lib/score";

/** What a statistics row stands for, and so which titles stand behind it. */
export const PICK_KINDS = ["genre", "tag", "score", "format", "released", "started", "country"] as const;
export type PickKind = (typeof PICK_KINDS)[number];
export interface StatPick {
  by: PickKind;
  value: string;
}

/** A tag AniList's voters give a title less than this describes it too loosely; its own counts sit nearest here. */
const TAG_RANK = 60;

export const pickParam = ({ by, value }: StatPick): string => `${by}:${value}`;

/** The pick as the address spells it; only the first colon separates, since a tag may carry one itself. */
export function parsePick(raw: string | null): StatPick | null {
  const at = raw?.indexOf(":") ?? -1;
  if (!raw || at < 1 || at === raw.length - 1) return null;
  const by = raw.slice(0, at) as PickKind;
  return PICK_KINDS.includes(by) ? { by, value: raw.slice(at + 1) } : null;
}

function matches(e: MediaListEntry, { by, value }: StatPick, scoreMax: number, tagged: ReadonlySet<number> | undefined): boolean {
  switch (by) {
    case "genre":
      return e.media.genres?.includes(value) ?? false;
    case "tag":
      return tagged?.has(e.mediaId) ?? false;
    case "score":
      return e.score > 0 && String(scoreStep(e.score, scoreMax)) === value;
    case "format":
      return e.media.format === value;
    case "released":
      return String(e.media.startDate?.year ?? e.media.seasonYear) === value;
    case "started":
      return String(e.startedAt?.year) === value;
    case "country":
      return e.media.countryOfOrigin === value;
  }
}

/** The titles behind a row, best rated first; planned ones stay out, as AniList's statistics leave them out. */
export function titlesFor(entries: readonly MediaListEntry[], pick: StatPick, scoreMax: number, tagged?: ReadonlySet<number>): MediaListEntry[] {
  const found = new Map<number, MediaListEntry>();
  for (const e of entries) {
    if (e.status !== "PLANNING" && !found.has(e.mediaId) && matches(e, pick, scoreMax, tagged)) found.set(e.mediaId, e);
  }
  return [...found.values()].sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
}

/** One listed title with its tags, which the list itself does not carry. */
export interface TaggedMedia {
  id: number;
  tags: { name: string; rank: number | null }[] | null;
}

export function taggedIds(media: readonly TaggedMedia[], tag: string): Set<number> {
  return new Set(media.filter((m) => m.tags?.some((x) => x.name === tag && (x.rank ?? 0) >= TAG_RANK)).map((m) => m.id));
}
