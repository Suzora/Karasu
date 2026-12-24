import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { rateReview, reviewFeed, type ReviewFilter } from "@/api/social";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { FilteredNotice } from "@/components/FilteredNotice";
import { Busy, Shimmer } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { patchReview } from "@/hooks/patchReview";
import { backendErrorText } from "@/lib/backendError";
import { blockReason } from "@/lib/contentFilter";
import { withoutBlocked } from "@/lib/blockedUsers";
import { nextPageParam } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useContentFilter } from "@/stores/contentFilter";
import { showToast } from "@/stores/toast";
import { ReviewCard, type ReviewVote } from "./ReviewCard";

/** Reviews across titles, a page per button press; with a `userId` they are one person's and leave the name out. */
export function ReviewList({ filter, empty, columns = false }: { filter: ReviewFilter; empty: string; columns?: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const canVote = useAuth((s) => s.mode === "anilist" && s.viewer !== null);
  const level = useContentFilter((s) => s.level);
  const filterReady = useContentFilter((s) => s.ready);
  const blocked = useBlockedUsers((s) => s.ids);
  const queryKey = ["social", "reviewFeed", filter.userId, filter.mediaType, filter.helpful];
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => reviewFeed(filter, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri && filterReady,
    // Never stale by age: a refetch would re-ask every loaded page.
    staleTime: Infinity,
  });
  const vote = useMutation({
    mutationFn: ({ id, rating }: { id: number; rating: ReviewVote }) => rateReview(id, rating),
    onSuccess: (res, { id }) => patchReview(qc, id, (r) => ({ ...r, ...res })),
    onError: (e) => showToast({ kind: "error", text: t("common.error", { message: backendErrorText(e, t) }) }),
  });

  // A review written between two requests moves the last of one page onto the next, so ids are kept once.
  const unique = [...new Map((query.data?.pages ?? []).flatMap((p) => p.reviews).map((r) => [r.id, r])).values()];
  const rows = withoutBlocked(unique, blocked, (r) => r.user?.id);
  const reasons = rows.map((r) => (r.media ? blockReason(r.media, level) : null));
  const shown = rows.filter((_, i) => reasons[i] === null);
  const grid = cn("grid grid-cols-1 gap-3", columns && "lg:grid-cols-2");

  if (query.error != null && !query.data) {
    return <ErrorState error={query.error} onRetry={() => qc.resetQueries({ queryKey, exact: true })} />;
  }
  if (!query.data) {
    return (
      <Busy>
        <div className={grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <Shimmer key={i} index={i} className="h-34 w-full rounded-control" />
          ))}
        </div>
      </Busy>
    );
  }
  return (
    <div className="space-y-3">
      <FilteredNotice adult={reasons.filter((r) => r === "adult").length} suggestive={reasons.filter((r) => r === "suggestive").length} />
      {rows.length === 0 && <EmptyState title={empty} />}
      {/* An opened essay is many times its neighbour's height, which then keeps its own instead of stretching. */}
      <div className={cn(grid, "has-[[aria-expanded=true]]:items-start")}>
        {shown.map((r) => (
          <ReviewCard
            key={r.id}
            review={r}
            media={r.media}
            hideUser={filter.userId !== undefined}
            canVote={canVote}
            votePending={vote.isPending}
            onVote={(rating) => vote.mutate({ id: r.id, rating })}
          />
        ))}
      </div>
      {query.isFetchNextPageError && <ErrorState inline error={query.error} />}
      {query.hasNextPage && (
        <Button variant="outline" size="control" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
          {t("social.loadMorePlain")}
        </Button>
      )}
    </div>
  );
}
