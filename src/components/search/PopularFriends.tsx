import { useMemo, useRef } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { UsersRound } from "lucide-react";
import { isTauri, TTL } from "@/api/anilist";
import { popularFriends, type SocialMedia } from "@/api/social";
import { displayTitle, type MediaType } from "@/api/types";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { FilteredNotice } from "@/components/FilteredNotice";
import { Busy, CoverGridSkeleton, HeaderSkeleton, Shimmer } from "@/components/Skeleton";
import { CoverCell } from "@/components/media/CoverCell";
import { InkImage } from "@/components/media/InkImage";
import { TitleLockup } from "@/components/media/TitleLockup";
import { cardClass } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { Avatar } from "@/components/ui/user-lockup";
import { useColumnCount } from "@/hooks/useColumnCount";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { withoutBlocked } from "@/lib/blockedUsers";
import { blockReason, shouldBlur } from "@/lib/contentFilter";
import { rankByFriends, type FriendTitle } from "@/lib/popularFriends";
import { SEARCH_DEFAULTS } from "@/lib/searchView";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useContentFilter } from "@/stores/contentFilter";
import { useTheme } from "@/stores/theme";
import { ShowAll, ShowAllHeading, searchHref } from "./ShowAll";

/** Faces beside the number; the number is the whole count. */
const FACES = 4;

/** The ranking behind the row and the list, asked once an hour for both; kept as long in memory, never on disk. */
function usePopularFriends(type: MediaType) {
  const viewerId = useAuth((s) => s.viewer?.id);
  const mode = useAuth((s) => s.mode);
  const level = useContentFilter((s) => s.level);
  const filterReady = useContentFilter((s) => s.ready);
  const blocked = useBlockedUsers((s) => s.ids);
  const queryKey = ["popularFriends", viewerId, type];
  const query = useQuery({
    queryKey,
    queryFn: () => popularFriends(type),
    enabled: isTauri && filterReady && mode === "anilist" && viewerId !== undefined,
    staleTime: TTL.hour * 1000,
    gcTime: TTL.hour * 1000,
  });
  const ranking = useMemo(() => {
    if (!query.data || viewerId === undefined) return null;
    const { titles, people, entries } = rankByFriends(withoutBlocked(query.data, blocked, (r) => r.user?.id), viewerId);
    const reasons = titles.map((x) => blockReason(x.media, level));
    return {
      titles: titles.filter((_, i) => reasons[i] === null),
      people,
      entries,
      adult: reasons.filter((r) => r === "adult").length,
      suggestive: reasons.filter((r) => r === "suggestive").length,
    };
  }, [query.data, viewerId, level, blocked]);
  return { query, queryKey, ranking };
}

/** Who is on a title, as overlapping faces; their names are read out, since no name stands beside them. */
function Faces({ friends, ring }: { friends: FriendTitle<SocialMedia>["friends"]; ring: string }) {
  const { t } = useTranslation();
  return (
    <span className="flex items-center">
      <span aria-hidden className="flex -space-x-1.5">
        {friends.slice(0, FACES).map((f) => (
          <Avatar key={f.id} name={f.name} src={f.avatar?.medium} size="sm" className={cn("ring-2", ring)} />
        ))}
      </span>
      <span className="sr-only">
        {t("search.friendsOn", { count: friends.length })}: {friends.map((f) => f.name).join(", ")}
      </span>
    </span>
  );
}

/** One row of covers on the search start page; it draws nothing where no two friends share a title. */
export function PopularFriendsRow({ type }: { type: MediaType }) {
  const { t } = useTranslation();
  const phone = usePhoneShell();
  const coverCols = useTheme((s) => s.coverCols);
  const { query, ranking } = usePopularFriends(type);

  if (query.isLoading) {
    return (
      <section className="space-y-4">
        <HeaderSkeleton index={0} />
        <CoverGridSkeleton count={coverCols} />
      </section>
    );
  }
  // An extra that failed to load leaves the page as it was; the list behind "Show all" names the error.
  if (!ranking || ranking.titles.length === 0) return null;
  const title = t("search.browseFriends");
  return (
    <section>
      <SectionHeader
        icon={UsersRound}
        title={title}
        meta={phone ? undefined : t("search.friendsMeta", { count: ranking.people, n: ranking.entries })}
        action={<ShowAll to={searchHref({ ...SEARCH_DEFAULTS, scope: type, browse: "friends" })} title={title} />}
      />
      <FriendsCovers type={type} titles={ranking.titles} />
    </section>
  );
}

/** The row's covers, cut to the columns drawn; apart from the row so the grid is there when its columns are measured. */
function FriendsCovers({ type, titles }: { type: MediaType; titles: FriendTitle<SocialMedia>[] }) {
  const grid = useRef<HTMLDivElement>(null);
  const coverCols = useTheme((s) => s.coverCols);
  const measured = useColumnCount(grid, coverCols);
  const columns = measured > 1 ? measured : coverCols;
  return (
    <div ref={grid} className="media-grid mt-4 gap-x-4 gap-y-5">
      {titles.slice(0, columns).map(({ media: m, friends }) => {
        const name = displayTitle(m.title);
        return (
          <CoverCell
            key={m.id}
            to={`/media/${m.id}`}
            cover={m.coverImage.large}
            media={m}
            revealLabel={name}
            data-media-id={m.id}
            data-media-type={type}
            data-media-title={name}
            caption={
              <>
                <p className="line-clamp-2 text-ui font-medium leading-snug text-ink-100">{name}</p>
                <p className="mt-1.5 flex items-center gap-2 pl-0.5 text-xs font-medium tabular-nums text-ink-500">
                  <Faces friends={friends} ring="ring-surface-950" />
                  <span aria-hidden>{friends.length}</span>
                </p>
              </>
            }
          />
        );
      })}
    </div>
  );
}

/** Every title at least two friends are on, the most friends first, with how far each of them is. */
export function PopularFriendsList({ type }: { type: MediaType }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const phone = usePhoneShell();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const { query, queryKey, ranking } = usePopularFriends(type);
  const heading = (
    <ShowAllHeading
      icon={UsersRound}
      title={t("search.browseFriends")}
      note={ranking && !phone ? t("search.friendsMeta", { count: ranking.people, n: ranking.entries }) : undefined}
      back={searchHref({ ...SEARCH_DEFAULTS, scope: type })}
    />
  );

  if (query.error != null && !ranking) {
    return (
      <>
        {heading}
        <ErrorState error={query.error} onRetry={() => qc.resetQueries({ queryKey, exact: true })} />
      </>
    );
  }
  if (!ranking) {
    return (
      <>
        {heading}
        <Busy>
          <div className="space-y-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <Shimmer key={i} index={i} className="h-18 w-full rounded-control" />
            ))}
          </div>
        </Busy>
      </>
    );
  }
  return (
    <>
      {heading}
      <FilteredNotice adult={ranking.adult} suggestive={ranking.suggestive} className="mb-3" />
      {ranking.titles.length === 0 && <EmptyState title={t("search.friendsNone")} hint={t("search.friendsNoneHint")} />}
      <ol className="space-y-1.5">
        {ranking.titles.map(({ media: m, friends }, i) => {
          const name = displayTitle(m.title);
          return (
            <li key={m.id}>
              <Link
                to={`/media/${m.id}`}
                data-media-id={m.id}
                data-media-type={type}
                data-media-title={name}
                className={cn(cardClass("flat", { interactive: true }), "flex items-center gap-3 px-3 py-2")}
              >
                <span className="w-6 shrink-0 text-right text-base font-semibold tabular-nums text-ink-500">{i + 1}</span>
                <span className="h-14 w-10 shrink-0 overflow-hidden rounded-cover bg-surface-800">
                  {m.coverImage.large && (
                    <InkImage
                      src={m.coverImage.large}
                      className={cn("size-full object-cover", shouldBlur(m, level, blurAdult) && "veil-thumb")}
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <TitleLockup title={m.title} />
                  <span className="mt-0.5 block truncate text-xs tabular-nums text-ink-500">
                    {friends.map((f) => `${f.name} ${f.progress}`).join(" · ")}
                  </span>
                </span>
                {!phone && <Faces friends={friends} ring="ring-surface-900" />}
                <span aria-hidden className="w-6 shrink-0 text-right text-base font-semibold tabular-nums text-ink-100">{friends.length}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </>
  );
}
