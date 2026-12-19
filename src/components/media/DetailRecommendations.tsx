import { useState } from "react";
import { Link } from "react-router";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { mediaRecommendations, type MediaDetail, type RecommendationPage, type TitleRecommendation } from "@/api/queries";
import { displayTitle } from "@/api/types";
import { ErrorState } from "@/components/EmptyState";
import { InkImage } from "@/components/media/InkImage";
import { RecVote } from "@/components/media/RecVote";
import { Button } from "@/components/ui/button";
import { isBlocked, shouldBlur } from "@/lib/contentFilter";
import { formatLabel } from "@/lib/format";
import { nextPageParam } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { useContentFilter } from "@/stores/contentFilter";

/** How many stand there before a press: the page's own answer on the desktop, fewer on the phone. */
const SHOWN = { desktop: 8, phone: 5 };

/** What others recommend to someone who liked this title; the first rows came with the page, more on a press. */
export function DetailRecommendations({ mediaId, first, phone }: { mediaId: number; first: RecommendationPage; phone: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const [open, setOpen] = useState(false);
  const key = ["titleRecommendations", mediaId];

  const query = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => mediaRecommendations(mediaId, pageParam),
    initialPageParam: 1,
    // Sorted by votes, so a page that ends at zero has nothing worth asking for behind it.
    getNextPageParam: (last) => ((last.nodes[last.nodes.length - 1]?.rating ?? 0) > 0 ? nextPageParam(last.pageInfo) : undefined),
    enabled: isTauri && open && first.pageInfo.hasNextPage === true,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const loaded = [first, ...(query.data?.pages ?? [])].flatMap((p) => p.nodes);
  const rows = [...new Map(loaded.flatMap((n) => (n.mediaRecommendation ? [[n.mediaRecommendation.id, { ...n, media: n.mediaRecommendation }] as const] : []))).values()]
    .filter((r) => (r.rating ?? 0) > 0 && !isBlocked(r.media, level));
  if (rows.length === 0) return null;

  const shown = open ? rows : rows.slice(0, phone ? SHOWN.phone : SHOWN.desktop);
  const more = open ? query.hasNextPage : rows.length > shown.length || first.pageInfo.hasNextPage === true;

  /** Keeps both cached answers honest without asking again. */
  const voted = (id: number, now: { rating: number | null; userRating: string | null }) => {
    const patch = (n: TitleRecommendation) =>
      n.mediaRecommendation?.id === id ? { ...n, rating: now.rating ?? n.rating, userRating: now.userRating } : n;
    const page = (p: RecommendationPage): RecommendationPage => ({ ...p, nodes: p.nodes.map(patch) });
    qc.setQueryData<MediaDetail>(["mediaDetail", mediaId], (old) => old && { ...old, recommendations: page(old.recommendations) });
    qc.setQueryData<InfiniteData<RecommendationPage>>(key, (old) => old && { ...old, pages: old.pages.map(page) });
  };

  return (
    <section>
      <h2 className="mb-1 text-lg text-ink-100">{t("detail.recommended")}</h2>
      {/* Two columns where both fit a title, never three, so the eight rows end level. */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(18rem,calc(50%-0.75rem))),1fr))] gap-x-6">
        {shown.map(({ media, rating, userRating }) => {
          const name = displayTitle(media.title);
          const facts = [media.format && formatLabel(media.format, t), media.startDate?.year, media.averageScore != null && `${media.averageScore}%`];
          return (
            <li key={media.id} className="flex min-w-0 items-center gap-3 border-b border-surface-850 py-2.5">
              <Link to={`/media/${media.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
                <span className="block h-16 w-11 shrink-0 overflow-hidden rounded-control">
                  <InkImage src={media.coverImage.large ?? ""} className={cn("size-full object-cover", shouldBlur(media, level, blurAdult) && "veil")} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm text-ink-100 transition-surface group-hover:text-accent-400">{name}</span>
                  <span className="mt-0.5 block text-xs text-ink-600">{facts.filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
              <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-600">
                <span title={t("detail.recommendedVotes")}>{rating}</span>
                <RecVote seedId={mediaId} mediaId={media.id} name={name} userRating={userRating} onVoted={(now) => voted(media.id, now)} />
              </span>
            </li>
          );
        })}
      </ul>
      {query.error != null && (
        <ErrorState inline error={query.error} onRetry={() => void (query.data ? query.fetchNextPage() : query.refetch())} className="mt-3" />
      )}
      {more && !query.error && (
        <Button
          variant="outline"
          size="control"
          className="mt-3"
          disabled={query.isFetching}
          onClick={() => (open ? void query.fetchNextPage() : setOpen(true))}
        >
          {t("social.loadMorePlain")}
        </Button>
      )}
    </section>
  );
}
