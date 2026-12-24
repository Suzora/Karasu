import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { ActivityPage } from "@/api/social";

/** Rewrites one activity wherever it is cached: every feed's loaded pages and its own page; null takes it out. */
export function patchActivity(qc: QueryClient, id: number, apply: (raw: object) => object | null): void {
  for (const scope of ["feed", "activities"] as const) {
    qc.setQueriesData<InfiniteData<ActivityPage>>({ queryKey: ["social", scope] }, (old) => {
      if (!old) return old;
      let touched = false;
      const pages = old.pages.map((p) => ({
        ...p,
        activities: p.activities.flatMap((raw) => {
          if ((raw as { id?: number })?.id !== id) return [raw];
          touched = true;
          const next = apply(raw as object);
          return next ? [next] : [];
        }),
      }));
      return touched ? { ...old, pages } : old;
    });
  }
  // Found by the id it carries, not by the page's: AniList answers an old link with the activity it was merged into.
  qc.setQueriesData<{ id?: number } | null>({ queryKey: ["social", "activity"] }, (old) => (old?.id === id ? apply(old) : old));
}
