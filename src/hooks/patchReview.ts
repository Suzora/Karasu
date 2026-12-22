import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { FeedReview, ReviewRow } from "@/api/social";

type AnyReview = ReviewRow | FeedReview;

/** Rewrites one review under its title and in every list across titles; null takes it out. */
export function patchReview(qc: QueryClient, id: number, apply: <R extends AnyReview>(review: R) => R | null): void {
  for (const scope of ["reviews", "reviewFeed"] as const) {
    qc.setQueriesData<InfiniteData<{ reviews: AnyReview[] }>>({ queryKey: ["social", scope] }, (old) => {
      if (!old?.pages.some((p) => p.reviews.some((r) => r.id === id))) return old;
      return { ...old, pages: old.pages.map((p) => ({ ...p, reviews: p.reviews.flatMap((r) => (r.id === id ? (apply(r) ?? []) : [r])) })) };
    });
  }
}

/** Drops the lists a saved review belongs in and its loaded text, so each is asked for again when next opened. */
export function forgetSavedReview(qc: QueryClient, id: number): void {
  qc.removeQueries({ queryKey: ["social", "reviewFeed"] });
  qc.removeQueries({ queryKey: ["social", "reviewBody", id] });
}
