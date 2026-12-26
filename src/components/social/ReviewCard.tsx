import { useId, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Lock, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { reviewBody, type ReviewRow, type SocialMedia } from "@/api/social";
import { displayTitle } from "@/api/types";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";
import { InkImage } from "@/components/media/InkImage";
import { Chip } from "@/components/ui/chip";
import { DisclosurePanel } from "@/components/ui/disclosure";
import { IconButton } from "@/components/ui/icon-button";
import { UserLockup } from "@/components/ui/user-lockup";
import { shouldBlur } from "@/lib/contentFilter";
import { relTimeFromSeconds } from "@/lib/relTime";
import { cn } from "@/lib/utils";
import { useContentFilter } from "@/stores/contentFilter";
import { Markdown } from "./Markdown";
import { OwnActions } from "./OwnPost";
import { PostMenu } from "./PostMenu";
import { reviewUrl } from "@/lib/anilistUrl";

export type ReviewVote = "UP_VOTE" | "DOWN_VOTE" | "NO_VOTE";

/** One review: a summary that expands into the essay, which the card carries or asks for once it is opened. */
export function ReviewCard({
  review: r,
  media,
  hideUser = false,
  canVote,
  votePending,
  onVote,
  own,
}: {
  review: Omit<ReviewRow, "body"> & { body?: string | null; private?: boolean | null };
  /** The title it is about, drawn with its cover wherever the page is not about that title. */
  media?: SocialMedia | null;
  /** On the writer's own profile the name would stand on every card. */
  hideUser?: boolean;
  canVote: boolean;
  votePending: boolean;
  onVote: (rating: ReviewVote) => void;
  /** Set on the viewer's own review. */
  own?: { onEdit: () => void; onDelete: () => Promise<unknown> };
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const bodyId = useId();
  const when = relTimeFromSeconds(r.createdAt, i18n.language, t("notif.now"));
  const text = useQuery({
    queryKey: ["social", "reviewBody", r.id],
    queryFn: () => reviewBody(r.id),
    enabled: expanded && r.body === undefined,
    staleTime: Infinity,
  });

  const writer = (
    <Link to={`/user/${encodeURIComponent(r.user?.name ?? "")}`} className="min-w-0">
      <UserLockup
        name={r.user?.name ?? "—"}
        src={r.user?.avatar?.medium}
        size="sm"
        nameClassName="text-xs font-medium text-ink-300"
        sub={<span className="block text-xs text-ink-600">{when}</span>}
      />
    </Link>
  );
  const marks = (
    <div className="flex shrink-0 items-center gap-3 coarse:gap-5">
      {r.private && (
        <Chip size="xs" tone="muted">
          <span className="flex items-center gap-1 whitespace-nowrap">
            <Lock aria-hidden className="size-3.5" />
            <span>{t("review.privateLabel")}</span>
          </span>
        </Chip>
      )}
      {r.score != null && (
        <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-300">
          <Star className="size-3.5 text-gold" fill="currentColor" />
          {t("detail.reviewScore", { n: r.score })}
        </span>
      )}
      {own && <OwnActions kind="review" excerpt={r.summary ?? ""} onEdit={own.onEdit} onDelete={own.onDelete} />}
      {r.user && <PostMenu who={r.user} kind="review" url={r.siteUrl ?? reviewUrl(r.id)} excerpt={r.summary} />}
    </div>
  );
  const summary = (
    <button
      onClick={() => setExpanded((v) => !v)}
      aria-expanded={expanded}
      aria-controls={bodyId}
      className={cn("block w-full text-left text-sm text-ink-100 transition-surface hover:text-accent-400", media ? "mt-1" : "mt-2")}
    >
      {r.summary}
    </button>
  );
  const essay = (
    <DisclosurePanel open={expanded} id={bodyId} className="mt-2 border-t border-hair pt-2">
      {text.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {text.error != null && <ErrorState inline error={text.error} onRetry={() => void text.refetch()} />}
      {/* siteUrl backs the parser's truncation notice, so "read the rest" has somewhere to go. */}
      {(r.body !== undefined || text.data) && (
        <Markdown source={r.body ?? text.data?.body ?? null} by={r.user} siteUrl={r.siteUrl ?? text.data?.siteUrl ?? undefined} />
      )}
    </DisclosurePanel>
  );
  const votes = (
    <Votes review={r} canVote={canVote} votePending={votePending} onVote={onVote} />
  );

  if (!media) {
    return (
      <div className="rounded-control bg-surface-900 surface-outline p-3">
        <div className="flex items-center justify-between gap-3">
          {writer}
          {marks}
        </div>
        {summary}
        {essay}
        <div className="mt-2">{votes}</div>
      </div>
    );
  }

  const title = displayTitle(media.title);
  return (
    <div className="flex flex-col rounded-control bg-surface-900 surface-outline p-3">
      <div className="flex flex-1 gap-3">
        {/* The title beside it is the same link, so the cover stays out of the tab order and the reading order. */}
        <Link to={`/media/${media.id}`} tabIndex={-1} aria-hidden className="h-28 w-19 shrink-0 self-start overflow-hidden rounded-inner bg-surface-800">
          {media.coverImage.large && (
            <InkImage src={media.coverImage.large} className={cn("size-full object-cover", shouldBlur(media, level, blurAdult) && "veil")} />
          )}
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3">
            <Link to={`/media/${media.id}`} className="min-w-0 truncate text-xs font-medium text-ink-500 hover:text-accent-400">
              {title}
            </Link>
            {marks}
          </div>
          {summary}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2">
            {hideUser ? <span className="text-xs text-ink-600">{when}</span> : writer}
            {votes}
          </div>
        </div>
      </div>
      {essay}
    </div>
  );
}

/** How many found it helpful, and the viewer's own thumb. */
function Votes({
  review: r,
  canVote,
  votePending,
  onVote,
}: {
  review: Pick<ReviewRow, "rating" | "ratingAmount" | "userRating">;
  canVote: boolean;
  votePending: boolean;
  onVote: (rating: ReviewVote) => void;
}) {
  const { t } = useTranslation();
  const up = r.userRating === "UP_VOTE";
  const down = r.userRating === "DOWN_VOTE";
  return (
    <div className="flex items-center gap-1.5">
      <span className="mr-1 text-xs text-ink-600">{t("review.helpful", { up: r.rating ?? 0, total: r.ratingAmount ?? 0 })}</span>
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
  );
}
