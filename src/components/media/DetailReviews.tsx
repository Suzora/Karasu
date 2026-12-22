import { lazy, Suspense, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { deleteReview, myReview, rateReview, reviews, type ReviewPage } from "@/api/social";
import { Presence } from "@/components/ui/presence";
import { showToast } from "@/stores/toast";
import { isTauri } from "@/api/anilist";
import { useAuth } from "@/stores/auth";
import { Shimmer } from "@/components/Skeleton";
import { ErrorState } from "@/components/EmptyState";
import { backendErrorText } from "@/lib/backendError";
import { uniqueById } from "@/lib/paging";
import { Button } from "@/components/ui/button";
import { ReviewCard } from "@/components/social/ReviewCard";

const ReviewComposerModal = lazy(() =>
  import("@/components/overlays/ReviewComposerModal").then((m) => ({ default: m.ReviewComposerModal })),
);

/** Reviews: choosing them spends the request, and voting patches the page with the server's numbers. */
export function DetailReviews({ mediaId, closed = false }: { mediaId: number; closed?: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [composer, setComposer] = useState<{
    existing: Awaited<ReturnType<typeof myReview>>;
  } | null>(null);
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  const canWrite = mode === "anilist" && viewer !== null;

  const revs = useInfiniteQuery({
    queryKey: ["social", "reviews", mediaId],
    queryFn: ({ pageParam }) => reviews(mediaId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.pageInfo.hasNextPage ? all.length + 1 : undefined),
    enabled: isTauri,
    staleTime: 30 * 60 * 1000,
  });

  const vote = useMutation({
    mutationFn: (vars: { id: number; rating: "UP_VOTE" | "DOWN_VOTE" | "NO_VOTE" }) =>
      rateReview(vars.id, vars.rating),
    onSuccess: (res, vars) => {
      qc.setQueryData(
        ["social", "reviews", mediaId],
        (old: InfiniteData<ReviewPage> | undefined) =>
          old && {
            ...old,
            pages: old.pages.map((p) => ({
              ...p,
              reviews: p.reviews.map((r) => (r.id === vars.id ? { ...r, ...res } : r)),
            })),
          },
      );
    },
    onError: (e) =>
      showToast({ kind: "error", text: t("common.error", { message: backendErrorText(e, t) }) }),
  });

  // The lookup happens on the click, not the mount; a query racing the detail page's own skips the budget check.
  const compose = useMutation({
    mutationFn: () => myReview(mediaId, viewer!.id),
    onSuccess: (mine) => setComposer({ existing: mine }),
    onError: (e) =>
      showToast({ kind: "error", text: t("common.error", { message: backendErrorText(e, t) }) }),
  });

  const erase = async (id: number) => {
    await deleteReview(id);
    qc.setQueryData<InfiniteData<ReviewPage>>(["social", "reviews", mediaId], (old) =>
      old && { ...old, pages: old.pages.map((p) => ({ ...p, reviews: p.reviews.filter((r) => r.id !== id) })) },
    );
  };

  const rows = uniqueById((revs.data?.pages ?? []).flatMap((p) => p.reviews));

  return (
    <div className="space-y-3">
      {revs.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {revs.error != null && !revs.isFetchNextPageError && (
        <ErrorState
          inline
          error={revs.error}
          onRetry={() => qc.resetQueries({ queryKey: ["social", "reviews", mediaId], exact: true })}
        />
      )}
      {revs.data && rows.length === 0 && (
        <p className="text-xs text-ink-600">{t("detail.reviewsNone")}</p>
      )}
      {rows.map((r) => (
        <ReviewCard
          key={r.id}
          review={r}
          canVote={canWrite}
          votePending={vote.isPending}
          onVote={(rating) => vote.mutate({ id: r.id, rating })}
          own={canWrite && r.user?.id === viewer.id ? { onEdit: () => compose.mutate(), onDelete: () => erase(r.id) } : undefined}
        />
      ))}
      {revs.isFetchNextPageError && <ErrorState inline error={revs.error} />}
      <div className="flex items-center gap-2">
        {revs.hasNextPage && (
          <Button
            variant="outline"
            size="control"
            onClick={() => revs.fetchNextPage()}
            disabled={revs.isFetchingNextPage}
          >
            {t("social.loadMorePlain")}
          </Button>
        )}
        {canWrite && closed && <p className="text-xs text-ink-600">{t("detail.reviewsClosed")}</p>}
        {canWrite && !closed && (
          <Button
            variant="outline"
            size="control"
            onClick={() => compose.mutate()}
            disabled={compose.isPending}
          >
            {t("review.write")}
          </Button>
        )}
      </div>
      {/* Presence, not PresenceIf: the boolean variant would hand the child a nulled existing for the length of the exit. */}
      <Presence value={composer}>
        {(c, leaving) => (
          <Suspense fallback={null}>
            <ReviewComposerModal
              mediaId={mediaId}
              existing={c.existing}
              onClose={() => setComposer(null)}
              leaving={leaving}
            />
          </Suspense>
        )}
      </Presence>
    </div>
  );
}
