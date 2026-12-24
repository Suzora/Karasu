import type { ReactNode } from "react";
import { useInfiniteQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import type { SocialUser, UserPage } from "@/api/social";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, PerchRule } from "@/components/EmptyState";
import { Busy, Shimmer } from "@/components/Skeleton";
import { cardClass } from "@/components/ui/card";
import { withoutBlocked } from "@/lib/blockedUsers";
import { fetchedCount, nextPageParam, remainingCount, uniqueById } from "@/lib/paging";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { staggerDelay } from "@/lib/motion";
import { UserRow } from "./UserRow";
import { cn } from "@/lib/utils";

/** Neither `refetch()` nor `maxPages` is used: one refetches every retained page, the other evicts from the far end. */
export function UserList({
  queryKey,
  fetchPage,
  emptyTitle,
  emptyHint,
  emptyActions,
  staleTime = 30 * 60 * 1000,
  enabled = true,
  countRemaining = true,
  onRemove,
}: {
  queryKey: QueryKey;
  fetchPage: (page: number) => Promise<UserPage>;
  emptyTitle: string;
  emptyHint?: string;
  /** Offered when the list is empty — `EmptyState` has always taken these. */
  emptyActions?: ReactNode;
  staleTime?: number;
  enabled?: boolean;
  /** Whether `pageInfo.total` is a real count; false for user search, where it is a capped sentinel. */
  countRemaining?: boolean;
  /** Offers each row's removal from the viewer's followers; only the viewer's own follower list passes it. */
  onRemove?: (user: SocialUser) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const blocked = useBlockedUsers((s) => s.ids);

  // Paged by a button, never a scroll: `fetchNextPage` on a click, and no `IntersectionObserver` is ever built.
  const q = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: 1,
    // From the response, never a local counter, which drifts on a failed retry and skips a page.
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri && enabled,
    staleTime,
  });

  if (q.isLoading) {
    return (
      <Busy className="space-y-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className={cn(cardClass("flat"), "flex items-center gap-3 p-3")}
          >
            <Shimmer className="size-9 rounded-full" index={i} />
            <Shimmer className="h-3 w-32 rounded-inner" index={i} />
          </div>
        ))}
      </Busy>
    );
  }

  const everyone = uniqueById((q.data?.pages ?? []).flatMap((p) => p.users));
  // The viewer's own followers stay whole, since a blocked one can be removed nowhere else in Karasu.
  const users = onRemove ? everyone : withoutBlocked(everyone, blocked, (u) => u.id);
  // Only with nothing to show; a later page's failure must not replace the pages being read.
  if (q.error && !users.length && !q.hasNextPage) {
    return (
      <ErrorState
        error={q.error}
        visual={<PerchRule />}
        onRetry={() => qc.resetQueries({ queryKey, exact: true })}
      />
    );
  }

  // Counted from what was fetched, so the label never promises rows a further request cannot bring.
  const pages = q.data?.pages ?? [];
  // Indexed rather than `.at(-1)`; the Linux `safari13` target in `vite.config.ts` has no `Array.prototype.at`.
  const remaining = remainingCount(
    pages.length ? pages[pages.length - 1].pageInfo : undefined,
    fetchedCount(pages),
  );

  // Shared by both returns; AniList serves empty pages with more behind, so the empty state needs the button too.
  const footer = (
    <>
      {q.error && <ErrorState error={q.error} inline className="pt-1" />}
      {q.hasNextPage && (
        <div className="pt-1">
          <Button
            variant="secondary"
            size="sm"
            disabled={q.isFetchingNextPage}
            onClick={() => void q.fetchNextPage()}
          >
            {q.isFetchingNextPage
              ? t("social.loadingMore")
              : countRemaining && remaining > 0
                ? t("social.loadMore", { n: remaining })
                : t("social.loadMorePlain")}
          </Button>
        </div>
      )}
    </>
  );

  if (!users.length) {
    return (
      <>
        <EmptyState
          visual={<PerchRule />}
          title={emptyTitle}
          hint={emptyHint}
          actions={emptyActions}
        />
        {footer}
      </>
    );
  }

  return (
    <div className="space-y-2">
      {users.map((u, i) => (
        <div
          key={u.id}
          className="animate-rise-in"
          // Cycles so a late row never waits, and is zero under reduced motion rather than a staggered wait.
          style={{ animationDelay: `${staggerDelay(i)}ms` }}
        >
          <UserRow user={u} onRemove={onRemove ? () => onRemove(u) : undefined} />
        </div>
      ))}

      {footer}
    </div>
  );
}
