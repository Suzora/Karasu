import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { isTauri } from "@/api/anilist";
import { likers, type LikeableType } from "@/api/social";
import { ErrorState } from "@/components/EmptyState";
import { Busy, Shimmer } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { Popover, type PopoverApi } from "@/components/ui/popover";
import { UserLockup } from "@/components/ui/user-lockup";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { withoutBlocked } from "@/lib/blockedUsers";
import { fetchedCount, nextPageParam, uniqueById } from "@/lib/paging";
import { useBlockedUsers } from "@/stores/blockedUsers";

interface Likeable {
  id: number;
  type: LikeableType;
  likeCount: number;
}

/** The count beside a heart; pressed, it names who liked the thing, and nothing is asked before that. */
export function LikersButton({ className, ...thing }: Likeable & { className: string }) {
  const { t } = useTranslation();
  const phone = usePhoneShell();
  return (
    <Popover
      label={t("social.likers")}
      variant={phone ? "sheet" : "dropdown"}
      width={260}
      renderTrigger={(props) => (
        <button type="button" {...props} aria-label={t("social.likersOpen", { count: thing.likeCount })} title={t("social.likers")} className={className}>
          <span className="tabular-nums">{thing.likeCount}</span>
        </button>
      )}
    >
      {({ closeThen }) => <LikersList {...thing} closeThen={closeThen} />}
    </Popover>
  );
}

function LikersList({ id, type, likeCount, closeThen }: Likeable & Pick<PopoverApi, "closeThen">) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const blocked = useBlockedUsers((s) => s.ids);
  const q = useInfiniteQuery({
    // The count is part of the key, so the viewer's own like or unlike asks again instead of showing the old names.
    queryKey: ["social", "likers", type, id, likeCount],
    queryFn: ({ pageParam }) => likers(id, type, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri,
    staleTime: 5 * 60 * 1000,
  });
  const users = withoutBlocked(uniqueById((q.data?.pages ?? []).flatMap((p) => p.users)), blocked, (u) => u.id);
  // AniList counts likes of accounts it no longer names, so the rest is said rather than left to look like a mistake.
  const unnamed = q.data && !q.hasNextPage ? Math.max(0, likeCount - fetchedCount(q.data.pages)) : 0;

  return (
    <div className="space-y-2">
      <h2 className="label-text text-ink-500">{t("social.likers")}</h2>
      {q.isLoading && (
        <Busy className="space-y-2">
          {[0, 1].map((i) => (
            <Shimmer key={i} className="h-7 w-32 rounded-inner" index={i} />
          ))}
        </Busy>
      )}
      <ul className="max-h-72 space-y-0.5 overflow-y-auto empty:hidden">
        {users.map((u) => {
          const to = `/user/${encodeURIComponent(u.name)}`;
          return (
            <li key={u.id}>
              <Link
                to={to}
                onClick={(e) => {
                  // The panel holds a history entry of its own, which has to unwind before the profile's is pushed.
                  e.preventDefault();
                  closeThen(() => void navigate(to));
                }}
                className="block rounded-control px-1.5 py-1 transition-surface hover:bg-surface-850"
              >
                <UserLockup name={u.name} src={u.avatar?.medium} size="sm" titleAttr nameClassName="text-xs text-ink-100" />
              </Link>
            </li>
          );
        })}
      </ul>
      {q.error && <ErrorState error={q.error} inline onRetry={() => void (users.length ? q.fetchNextPage() : q.refetch())} className="text-xs" />}
      {unnamed > 0 && <p className="text-xs text-ink-600">{t("social.likersMore", { count: unnamed })}</p>}
      {q.hasNextPage && !q.error && (
        <Button variant="secondary" size="sm" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {q.isFetchingNextPage ? t("social.loadingMore") : t("social.loadMorePlain")}
        </Button>
      )}
    </div>
  );
}
