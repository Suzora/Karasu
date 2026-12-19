import { lazy, Suspense, useId, useState } from "react";
import { Link } from "react-router";
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { deleteReview, myReview, rateReview, reviews, type ReviewPage, type ReviewRow } from "@/api/social";
import { UserLockup } from "@/components/ui/user-lockup";
import { Markdown } from "@/components/social/Markdown";
import { Presence } from "@/components/ui/presence";
import { relTimeFromSeconds } from "@/lib/relTime";
import { showToast } from "@/stores/toast";
import { isTauri } from "@/api/anilist";
import { useAuth } from "@/stores/auth";
import { Shimmer } from "@/components/Skeleton";
import { ErrorState } from "@/components/EmptyState";
import { backendErrorText } from "@/lib/backendError";
import { Button } from "@/components/ui/button";
import { DisclosurePanel } from "@/components/ui/disclosure";
import { IconButton } from "@/components/ui/icon-button";
import { OwnActions } from "@/components/social/OwnPost";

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

  const rows = (revs.data?.pages ?? []).flatMap((p) => p.reviews);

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

/** One review: a summary that expands into the essay it already carries. */
function ReviewCard({
  review: r,
  canVote,
  votePending,
  onVote,
  own,
}: {
  review: ReviewRow;
  canVote: boolean;
  votePending: boolean;
  onVote: (rating: "UP_VOTE" | "DOWN_VOTE" | "NO_VOTE") => void;
  /** Set on the viewer's own review. */
  own?: { onEdit: () => void; onDelete: () => Promise<unknown> };
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const up = r.userRating === "UP_VOTE";
  const down = r.userRating === "DOWN_VOTE";

  return (
    <div className="rounded-control bg-surface-900 surface-outline p-3">
      <div className="flex items-center justify-between gap-3">
        <Link to={`/user/${encodeURIComponent(r.user?.name ?? "")}`} className="min-w-0">
          <UserLockup
            name={r.user?.name ?? "—"}
            src={r.user?.avatar?.medium}
            size="sm"
            nameClassName="text-xs font-medium text-ink-300"
            sub={
              <span className="block text-xs text-ink-600">
                {relTimeFromSeconds(r.createdAt, i18n.language, t("notif.now"))}
              </span>
            }
          />
        </Link>
        <div className="flex shrink-0 items-center gap-3 coarse:gap-5">
        {r.score != null && (
          <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-300">
            <Star className="size-3.5 text-gold" fill="currentColor" />
            {t("detail.reviewScore", { n: r.score })}
          </span>
        )}
          {own && <OwnActions kind="review" excerpt={r.summary ?? ""} onEdit={own.onEdit} onDelete={own.onDelete} />}
        </div>
      </div>

      <button
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-controls={bodyId}
        className="mt-2 block w-full text-left text-sm text-ink-100 transition-surface hover:text-accent-400"
      >
        {r.summary}
      </button>

      <DisclosurePanel open={expanded} id={bodyId} className="mt-2 border-t border-hair pt-2">
        {/* siteUrl backs the parser's truncation notice, so "read the rest" has somewhere to go. */}
        <Markdown source={r.body} siteUrl={r.siteUrl ?? undefined} />
      </DisclosurePanel>

      <div className="mt-2 flex items-center gap-1.5">
        <span className="mr-1 text-xs text-ink-600">
          {t("review.helpful", { up: r.rating ?? 0, total: r.ratingAmount ?? 0 })}
        </span>
        {canVote && (
          <>
            {/* The filled glyph says pressed as well as the colour does, so the state never rests on colour alone. */}
            <IconButton
              size="xs"
              onClick={() => onVote(up ? "NO_VOTE" : "UP_VOTE")}
              disabled={votePending}
              aria-pressed={up}
              aria-label={t("review.voteUp")}
              title={t("review.voteUp")}
              className={up ? "text-success hover:text-success" : undefined}
            >
              <ThumbsUp className="size-3.5" fill={up ? "currentColor" : "none"} />
            </IconButton>
            <IconButton
              size="xs"
              onClick={() => onVote(down ? "NO_VOTE" : "DOWN_VOTE")}
              disabled={votePending}
              aria-pressed={down}
              aria-label={t("review.voteDown")}
              title={t("review.voteDown")}
              className={down ? "text-danger hover:text-danger" : undefined}
            >
              <ThumbsDown className="size-3.5" fill={down ? "currentColor" : "none"} />
            </IconButton>
          </>
        )}
      </div>
    </div>
  );
}
