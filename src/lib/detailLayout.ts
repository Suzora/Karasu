/** One part of the detail page below its header and progress band. */
export type DetailSection =
  | "description"
  | "altTitles"
  | "info"
  | "tags"
  | "trailer"
  | "statuses"
  | "scores"
  | "tabs"
  | "related"
  | "recommended"
  | "links";

/** The maintainer's phone order of 2026-10-17, its episodes, cast, trend and reviews under one switch since 2026-12-15. */
const PHONE: DetailSection[] = ["description", "altTitles", "info", "tags", "trailer", "statuses", "scores", "tabs", "related", "recommended", "links"];

/** The narrowest page, in px, whose second column still holds a title's parts beside the side column. */
const SIDE_COLUMN_FROM = 672;

/** Whether a page of this width has room for the side column; one not measured yet counts as wide. */
export function fitsSideColumn(width: number): boolean {
  return width === 0 || width >= SIDE_COLUMN_FROM;
}

/** Which parts go in the desktop's standing side column and which in the scrolling one, top to bottom. */
export function detailSections(phone: boolean): { side: DetailSection[]; main: DetailSection[] } {
  if (phone) return { side: [], main: PHONE };
  return {
    side: ["info", "links"],
    main: ["description", "scores", "statuses", "related", "recommended", "tabs", "trailer", "altTitles", "tags"],
  };
}

/** One part behind the detail page's switch; each loads its own data when chosen. */
export type DetailTab = "episodes" | "reviews" | "cast" | "friends" | "trend" | "forum";

/** The switch's parts in the maintainer's order; `episodes` for a title that has any, `friends` for an account. */
export function detailTabs(has: { episodes: boolean; friends: boolean }): DetailTab[] {
  return [...(has.episodes ? ["episodes" as const] : []), "reviews", "cast", ...(has.friends ? ["friends" as const] : []), "trend", "forum"];
}
