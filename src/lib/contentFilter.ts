/** Every content-filter rule lives here so no render site reimplements one; "Ecchi" is a genre, not `isAdult`. */
export type ContentFilterLevel = "off" | "moderate" | "strict";

export const CONTENT_FILTER_LEVELS: ContentFilterLevel[] = [
  "off",
  "moderate",
  "strict",
];

/** Genres hidden at the strict level but allowed at moderate. */
const SUGGESTIVE_GENRES = ["ecchi"];

/** Shape every render site can supply; both fields are optional on purpose. */
export interface Filterable {
  isAdult?: boolean | null;
  genres?: string[] | null;
}

export type BlockReason = "adult" | "suggestive";

/** Why `media` is hidden at `level`, or null; adult wins over suggestive so a title is never counted twice. */
export function blockReason(
  media: Filterable | null | undefined,
  level: ContentFilterLevel,
): BlockReason | null {
  if (level === "off" || !media) return null;
  if (media.isAdult) return "adult";
  if (
    level === "strict" &&
    (media.genres ?? []).some((g) => SUGGESTIVE_GENRES.includes(g.toLowerCase()))
  ) {
    return "suggestive";
  }
  return null;
}

/** Whether `media` should be hidden at `level`. */
export function isBlocked(
  media: Filterable | null | undefined,
  level: ContentFilterLevel,
): boolean {
  return blockReason(media, level) !== null;
}

/** How many of `media` are shown at `level`, and how many are hidden for each reason; a missing title is neither. */
export function countShown(
  media: readonly (Filterable | null | undefined)[],
  level: ContentFilterLevel,
): { shown: number; adult: number; suggestive: number } {
  const out = { shown: 0, adult: 0, suggestive: 0 };
  for (const m of media) if (m) out[blockReason(m, level) ?? "shown"]++;
  return out;
}

/** Whether a bare genre/tag name is hidden, for aggregate views that have no media object to test. */
export function isBlockedGenre(
  name: string,
  level: ContentFilterLevel,
): boolean {
  if (level === "off") return false;
  const g = name.toLowerCase();
  if (g === "hentai") return true;
  return level === "strict" && SUGGESTIVE_GENRES.includes(g);
}

/** Whether a tag of AniList's collection is hidden: the adult ones are, at any level but off. */
export function isBlockedTag(tag: { isAdult?: boolean | null }, level: ContentFilterLevel): boolean {
  return level !== "off" && tag.isAdult === true;
}

/** Server-side `isAdult` argument for Page.media, when it can be applied. */
export function adultQueryArg(level: ContentFilterLevel): boolean | undefined {
  return level === "off" ? undefined : false;
}

/** The variables fragment; keep `$isAdult` absent rather than null when unfiltered, or AniList returns zero results. */
export function adultVars(isAdult?: boolean): { isAdult?: boolean } {
  return isAdult === undefined ? {} : { isAdult };
}

/** Narrows an unvalidated stored value to a level, defaulting to strict. */
export function toLevel(value: string | null | undefined): ContentFilterLevel {
  return value === "off" || value === "moderate" || value === "strict"
    ? value
    : "strict";
}

/** Whether explicit artwork arrives blurred; kept apart from `isBlocked` and `isAdult`-only, since Ecchi is a genre. */
export function shouldBlur(
  media: Filterable | null | undefined,
  level: ContentFilterLevel,
  blurAdult: boolean,
): boolean {
  if (!blurAdult || !media?.isAdult) return false;
  // A blocked title is never rendered, but a render site that forgot `isBlocked` should still blur.
  return !isBlocked(media, level) || level !== "off";
}

/** Who wrote a text: a person, null where nobody can say, or "app" for a preview and AniList's database texts. */
export type TextAuthor = { id: number; isFollowing?: boolean | null } | null | "app";

/** Whether a text's pictures arrive veiled; AniList marks none as explicit, so every one of a stranger's is. */
export function veilsPictures(
  by: TextAuthor,
  viewerId: number | undefined,
  level: ContentFilterLevel,
): boolean {
  if (level === "off" || by === "app") return false;
  return !by || (by.id !== viewerId && by.isFollowing !== true);
}

/** Whether `from`'s artwork may stand in for `to`'s: never a hidden title's, and never explicit art on a title that is not. */
export function canLendArt(
  from: Filterable | null | undefined,
  to: Filterable,
  level: ContentFilterLevel,
): boolean {
  if (!from || isBlocked(from, level)) return false;
  return !from.isAdult || !!to.isAdult;
}
