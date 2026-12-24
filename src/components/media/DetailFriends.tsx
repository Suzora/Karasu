import { Link } from "react-router";
import { Star } from "lucide-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { mediaFriends } from "@/api/social";
import type { MediaType } from "@/api/types";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/user-lockup";
import { withoutBlocked } from "@/lib/blockedUsers";
import { nextPageParam, uniqueById } from "@/lib/paging";
import { formatScore } from "@/lib/scoreFormat";
import { statusColorVar } from "@/lib/statusColors";
import { useAuth, useScoreFormat } from "@/stores/auth";
import { useBlockedUsers } from "@/stores/blockedUsers";

/** Where the people the viewer follows stand on this title; opening the part spends the request. */
export function DetailFriends({ mediaId, type, total }: { mediaId: number; type: MediaType; total: number | null }) {
  const { t, i18n } = useTranslation();
  const viewerId = useAuth((s) => s.viewer?.id);
  const format = useScoreFormat();
  const blocked = useBlockedUsers((s) => s.ids);
  const friends = useInfiniteQuery({
    queryKey: ["mediaFriends", viewerId, mediaId, format],
    queryFn: ({ pageParam }) => mediaFriends(mediaId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri && viewerId !== undefined,
    staleTime: 5 * 60 * 1000,
  });
  const entries = withoutBlocked(uniqueById((friends.data?.pages ?? []).flatMap((p) => p.entries)), blocked, (e) => e.user.id);

  return (
    <div className="@container space-y-3">
      {friends.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {friends.data && entries.length === 0 && <p className="text-xs text-ink-600">{t("detail.friendsNone")}</p>}
      <ul className="grid grid-cols-1 gap-2 empty:hidden @md:grid-cols-2">
        {entries.map((e) => (
          <li key={e.id} className="min-w-0">
            <Link
              to={`/user/${encodeURIComponent(e.user.name)}`}
              className="flex items-center gap-2.5 rounded-control bg-surface-900 surface-outline p-2 transition-surface hover:bg-surface-850"
            >
              <Avatar src={e.user.avatar?.medium} name={e.user.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-ink-100">{e.user.name}</span>
                {e.status && (
                  <span className="flex items-center gap-1.5 text-xs text-ink-500">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: statusColorVar(e.status) }} />
                    <span className="truncate">{t(`status.${type}.${e.status}`)}</span>
                    {!!e.progress && <span className="shrink-0 tabular-nums">· {total ? `${e.progress} / ${total}` : e.progress}</span>}
                  </span>
                )}
              </span>
              {!!e.score && (
                <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-300">
                  <Star aria-hidden className="size-3.5 text-ink-500" />
                  {formatScore(format, e.score, i18n.language)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {friends.error != null && (
        <ErrorState inline error={friends.error} onRetry={() => void (entries.length ? friends.fetchNextPage() : friends.refetch())} />
      )}
      {friends.hasNextPage && !friends.error && (
        <Button variant="outline" size="control" onClick={() => void friends.fetchNextPage()} disabled={friends.isFetchingNextPage}>
          {t("social.loadMorePlain")}
        </Button>
      )}
    </div>
  );
}
