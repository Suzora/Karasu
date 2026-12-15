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
  | "links";

/** The maintainer's phone order of 2026-10-17, its episodes, cast, trend and reviews under one switch since 2026-12-15. */
const PHONE: DetailSection[] = ["description", "altTitles", "info", "tags", "trailer", "statuses", "scores", "tabs", "related", "links"];

/** Which parts go in the desktop's standing side column and which in the scrolling one, top to bottom. */
export function detailSections(phone: boolean): { side: DetailSection[]; main: DetailSection[] } {
  if (phone) return { side: [], main: PHONE };
  return {
    side: ["info", "links"],
    main: ["description", "scores", "statuses", "related", "tabs", "trailer", "altTitles", "tags"],
  };
}

/** One part behind the detail page's switch; each loads its own data when chosen. */
export type DetailTab = "episodes" | "reviews" | "cast" | "trend";

/** The switch's parts in the maintainer's order; a manga or an unaired title has no episodes to list. */
export function detailTabs(hasEpisodes: boolean): DetailTab[] {
  return hasEpisodes ? ["episodes", "reviews", "cast", "trend"] : ["reviews", "cast", "trend"];
}
