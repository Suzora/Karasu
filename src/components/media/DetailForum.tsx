import { lazy, Suspense, useId, useState } from "react";
import { Link } from "react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, ChevronDown, EyeOff, Lock, MessageSquare, PenSquare } from "lucide-react";
import { isTauri } from "@/api/anilist";
import { titleThreads } from "@/api/social";
import { displayTitle, type Media, type MediaListStatus, type MediaType } from "@/api/types";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { DisclosurePanel } from "@/components/ui/disclosure";
import { PresenceIf } from "@/components/ui/presence";
import { withoutBlocked } from "@/lib/blockedUsers";
import { nextPageParam } from "@/lib/paging";
import { relTimeFromSeconds } from "@/lib/relTime";
import { seenUpTo, titleForum, type Span, type TitleThread } from "@/lib/titleForum";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useBlockedUsers } from "@/stores/blockedUsers";

// Shown only after a click, so the composer's code loads with that click.
const NewThreadModal = lazy(() => import("@/components/overlays/NewThreadModal").then((m) => ({ default: m.NewThreadModal })));

/** "Episode 8" or "Episodes 1 to 4", as the title counts them. */
function spanLabel({ from, to }: Span, type: MediaType, t: TFunction): string {
  if (from === to) return type === "MANGA" ? t("common.chapter", { n: from }) : t("common.episode", { n: from });
  return type === "MANGA" ? t("detail.chapterSpan", { from, to }) : t("detail.episodeSpan", { from, to });
}

/** One thread as a line: its episode and last reply, or its own title where it is about no episode. */
function ThreadLine({ thread, label, seen }: { thread: TitleThread; label?: string; seen?: string }) {
  const { t, i18n } = useTranslation();
  const when = thread.repliedAt ?? thread.createdAt ?? 0;
  const replies = (thread.replyCount ?? 0).toLocaleString(i18n.language);
  return (
    <li>
      <Link
        to={`/thread/${thread.id}`}
        className={cn(
          "focus-inset flex min-h-9 items-center gap-3 rounded-control px-2 text-sm transition-surface hover:bg-surface-850 coarse:min-h-11",
          seen ? "text-ink-500" : "text-ink-100",
        )}
      >
        {label ? (
          <>
            <span className="shrink-0 tabular-nums">{label}</span>
            <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-600">
              {when > 0 && relTimeFromSeconds(when, i18n.language, t("notif.now"))}
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{thread.title?.trim() || t("social.untitledThread")}</span>
        )}
        {thread.isLocked && <Lock aria-hidden className="size-3.5 shrink-0 text-ink-600" />}
        {seen && <Check role="img" aria-label={seen} className="size-3.5 shrink-0 text-ink-600" />}
        <span className="flex min-w-12 shrink-0 items-center justify-end gap-1 text-xs tabular-nums text-ink-600">
          <MessageSquare aria-hidden className="size-3.5" />
          {replies}
        </span>
      </Link>
    </li>
  );
}

/** The forum's threads about this title, by episode; opening the part spends the request. */
export function DetailForum({
  media,
  entry,
}: {
  media: Pick<Media, "id" | "title"> & { type: MediaType };
  entry: { status: MediaListStatus; progress: number } | null;
}) {
  const { t } = useTranslation();
  const mode = useAuth((s) => s.mode);
  const blocked = useBlockedUsers((s) => s.ids);
  const [composing, setComposing] = useState(false);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const manga = media.type === "MANGA";

  const query = useInfiniteQuery({
    // Under the forum's key, so a thread created here or there refreshes both.
    queryKey: ["social", "forum", "media", media.id],
    queryFn: ({ pageParam }) => titleThreads(media.id, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri,
    staleTime: 10 * 60 * 1000,
  });
  const threads = withoutBlocked((query.data?.pages ?? []).flatMap((p) => p.threads), blocked, (th) => th.user?.id);
  const { ahead, seen, general } = titleForum(threads, seenUpTo(entry));
  const aheadLabel = ahead.length
    ? spanLabel({ from: Math.min(...ahead.map((d) => d.span.from)), to: ahead[0].span.to }, media.type, t)
    : "";
  const episodic = ahead.length + seen.length > 0;

  const newThread = mode === "anilist" && (
    <Button variant="outline" size="control" onClick={() => setComposing(true)}>
      <PenSquare className="size-3.5" />
      {t("forum.newThread")}
    </Button>
  );
  const heading = (text: string, action?: boolean) => (
    <div className="mb-1 flex min-h-9 items-center gap-3">
      <h3 className="min-w-0 flex-1 text-sm font-semibold text-ink-100">{text}</h3>
      {action && newThread}
    </div>
  );

  return (
    <div className="space-y-4">
      {query.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {query.data && threads.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-600">{t("detail.forumNone")}</p>
          {newThread}
        </div>
      )}
      {episodic && (
        <div>
          {heading(manga ? t("common.chapters") : t("common.episodes"), true)}
          {ahead.length > 0 && (
            <>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen(!open)}
                className="focus-inset flex min-h-11 w-full items-center gap-2 rounded-control bg-surface-850 px-3 text-left text-sm text-ink-300 transition-surface hover:text-ink-100"
              >
                <EyeOff aria-hidden className="size-4 shrink-0 text-ink-600" />
                <span className="min-w-0 flex-1">
                  {manga ? t("detail.forumAheadManga", { what: aheadLabel }) : t("detail.forumAheadAnime", { what: aheadLabel })}
                </span>
                <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-ink-600 transition-transform", open && "rotate-180")} />
              </button>
              <DisclosurePanel id={panelId} open={open}>
                <ul className="-mx-2 pt-1">
                  {ahead.map((d) => <ThreadLine key={d.thread.id} thread={d.thread} label={spanLabel(d.span, media.type, t)} />)}
                </ul>
              </DisclosurePanel>
            </>
          )}
          <ul className="-mx-2 mt-1 empty:hidden">
            {seen.map((d) => (
              <ThreadLine
                key={d.thread.id}
                thread={d.thread}
                label={spanLabel(d.span, media.type, t)}
                seen={manga ? t("detail.chapterSeen") : t("detail.episodeSeen")}
              />
            ))}
          </ul>
        </div>
      )}
      {general.length > 0 && (
        <div>
          {heading(t("detail.forumGeneral"), !episodic)}
          <ul className="-mx-2">{general.map((thread) => <ThreadLine key={thread.id} thread={thread} />)}</ul>
        </div>
      )}
      {query.error != null && (
        <ErrorState inline error={query.error} onRetry={() => void (threads.length ? query.fetchNextPage() : query.refetch())} />
      )}
      {query.hasNextPage && !query.error && (
        <Button variant="outline" size="control" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
          {t("social.loadMorePlain")}
        </Button>
      )}
      <PresenceIf when={composing}>
        {(leaving) => (
          <Suspense fallback={null}>
            <NewThreadModal
              about={{ id: media.id, title: displayTitle(media.title), type: media.type }}
              onClose={() => setComposing(false)}
              leaving={leaving}
            />
          </Suspense>
        )}
      </PresenceIf>
    </div>
  );
}
