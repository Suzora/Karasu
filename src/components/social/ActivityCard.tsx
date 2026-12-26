import { useId, useState } from "react";
import { Link } from "react-router";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell, BellRing, Heart, Lock, MessageSquare, Pin } from "lucide-react";
import { formatProgress, PROGRESS_VERBS, splitSentence, type FeedItem } from "@/lib/activity";
import { displayTitle } from "@/api/types";
import { isTauri } from "@/api/anilist";
import { activityReplies, type ActivityReply, type ActivityReplyPage } from "@/api/social";
import { UserLockup } from "@/components/ui/user-lockup";
import { Button } from "@/components/ui/button";
import { DisclosurePanel } from "@/components/ui/disclosure";
import { Shimmer } from "@/components/Skeleton";
import { cardClass } from "@/components/ui/card";
import { Markdown } from "./Markdown";
import { MarkdownTextarea } from "./MarkdownTextarea";
import { sentenceFor } from "./activitySentence";
import { nextPageParam, uniqueById } from "@/lib/paging";
import { relTimeFromSeconds } from "@/lib/relTime";
import { validatePost } from "@/lib/composer";
import { canTogglePin, donatorLabel } from "@/lib/donator";
import { Chip } from "@/components/ui/chip";
import { useSocialActions } from "@/hooks/useSocialActions";
import { useActivityPost } from "@/hooks/useActivityPost";
import { useAuth } from "@/stores/auth";
import { agreeFirst } from "@/stores/postRules";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/EmptyState";
import { LikeButton, reactionClass } from "./LikeButton";
import { OwnActions, PostEditor } from "./OwnPost";
import { HiddenLine, PostMenu, SiteLink } from "./PostMenu";
import { IconButton } from "@/components/ui/icon-button";
import { textLinkClass } from "@/components/ui/text-link";
import { shouldBlur } from "@/lib/contentFilter";
import { useContentFilter } from "@/stores/contentFilter";
import { isBlockedUser } from "@/lib/blockedUsers";
import { useBlockedUsers } from "@/stores/blockedUsers";

/** The list-activity sentence, translated whole, with the title link in its slot. */
function ListSentence({ item }: { item: Extract<FeedItem, { kind: "list" }> }) {
  const { t } = useTranslation();

  const titleLink = item.media ? (
    <Link to={`/media/${item.media.id}`} className={textLinkClass}>
      {displayTitle(item.media.title)}
    </Link>
  ) : null;

  // Missing a verb, title or needed progress, AniList's own words beat a sentence with a hole in it.
  if (
    item.verb === null ||
    item.media === null ||
    (PROGRESS_VERBS.has(item.verb) && item.progress === null)
  ) {
    return (
      <p>
        <span>{item.rawStatus}</span>
        {item.progress && (
          <span className="tabular-nums text-ink-100"> {formatProgress(item.progress)}</span>
        )}
        {titleLink && <> {titleLink}</>}
      </p>
    );
  }

  const n = item.progress ? formatProgress(item.progress) : undefined;
  const { before, after } = splitSentence(sentenceFor(item.verb, t, n));
  return (
    <p>
      {before}
      {titleLink}
      {after}
    </p>
  );
}

/** The flat reply list AniList returns — one level, which is its own shape. */
function ActivityReplies({ item }: { item: FeedItem }) {
  const activityId = item.id;
  const qc = useQueryClient();
  const { t, i18n } = useTranslation();
  const mode = useAuth((s) => s.mode);
  const viewerId = useAuth((s) => s.viewer?.id);
  const { reply, editReply, eraseReply } = useSocialActions();
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const blocked = useBlockedUsers((s) => s.ids);
  const [shownAnyway, setShownAnyway] = useState<ReadonlySet<number>>(new Set());

  // One flat list, since likes, edits and new replies are written into it; the page to ask for next stands beside it.
  const repliesKey = ["social", "activityReplies", activityId];
  const nextKey = ["social", "activityRepliesNext", activityId];
  const keepNext = (page: ActivityReplyPage) => qc.setQueryData(nextKey, nextPageParam(page.pageInfo) ?? null);
  const q = useQuery({
    queryKey: repliesKey,
    queryFn: async () => {
      const page = await activityReplies(activityId);
      keepNext(page);
      return page.replies;
    },
    enabled: isTauri,
    staleTime: 60 * 1000,
  });
  const next = useQuery<number | null>({ queryKey: nextKey, queryFn: skipToken }).data;
  const more = useMutation({
    mutationFn: (page: number) => activityReplies(activityId, page),
    onSuccess: (page, asked) => {
      // A refetch starts the list over at its first page, so a page asked for before it would leave a gap.
      if (qc.isFetching({ queryKey: repliesKey, exact: true }) > 0 || qc.getQueryData(nextKey) !== asked) return;
      // By id, which is by age: an own reply sent before this page arrived belongs after what the page brings.
      qc.setQueryData<ActivityReply[]>(repliesKey, (old) => old && uniqueById([...old, ...page.replies]).sort((a, b) => a.id - b.id));
      keepNext(page);
    },
  });

  const check = validatePost(draft);
  const submitReply = () => {
    if (!check.ok || reply.isPending) return;
    agreeFirst(() => reply.mutate({ activityId, text: check.text }, { onSuccess: () => setDraft("") }));
  };

  return (
    <div className="mt-3 space-y-2 border-l-2 border-hair pl-3">
      {q.isLoading && <Shimmer className="h-3 w-32 rounded-inner" />}
      {/* A failed fetch says nothing about the thread, so it must not fall through to "no replies yet". */}
      {q.error && (
        <ErrorState
          inline
          error={q.error}
          title={(reason) => t("social.repliesFailed", { message: reason })}
          onRetry={() => q.refetch()}
          className="text-xs"
        />
      )}
      {q.data?.map((r) =>
        isBlockedUser(r.user?.id, blocked) && !shownAnyway.has(r.id) ? (
          <HiddenLine key={r.id} kind="reply" onShow={() => setShownAnyway((old) => new Set(old).add(r.id))} />
        ) : (
        <div key={r.id} className="text-sm">
          <div className="flex items-center justify-between gap-2">
            <Link
              to={`/user/${encodeURIComponent(r.user?.name ?? "")}`}
              className="min-w-0"
            >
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
            <div className="flex shrink-0 items-center gap-2 coarse:gap-4">
            {mode === "anilist" && r.user?.id === viewerId && (
              <OwnActions
                kind="reply"
                excerpt={r.text ?? ""}
                onEdit={() => setEditing(r.id)}
                onDelete={() => eraseReply(activityId, r.id)}
              />
            )}
            <LikeButton
              id={r.id}
              type="ACTIVITY_REPLY"
              activityId={activityId}
              likeCount={r.likeCount ?? 0}
              isLiked={r.isLiked === true}
            />
            {/* AniList gives a reply no page of its own, so its report starts from the post it stands under. */}
            {r.user && <PostMenu who={r.user} kind="reply" url={item.siteUrl} excerpt={r.text} />}
            </div>
          </div>
          {editing === r.id ? (
            <PostEditor text={r.text ?? ""} onSave={(text) => editReply(activityId, r.id, text)} onClose={() => setEditing(null)} />
          ) : (
            <Markdown source={r.text} by={r.user} className="mt-1" />
          )}
        </div>
        ),
      )}
      {!q.isLoading && !q.error && !q.data?.length && (
        <p className="text-xs text-ink-600">{t("social.noReplies")}</p>
      )}
      {more.error && <ErrorState inline error={more.error} className="text-xs" />}
      {next != null && (
        <Button variant="secondary" size="sm" disabled={more.isPending || q.isFetching} onClick={() => more.mutate(next)}>
          {more.isPending ? t("social.loadingMore") : t("social.loadMorePlain")}
        </Button>
      )}

      {item.isLocked && (
        <p className="flex items-center gap-1.5 text-xs text-ink-600">
          <Lock aria-hidden className="size-3.5 shrink-0" />
          {t("social.repliesLocked")}
        </p>
      )}
      {mode === "anilist" && !item.isLocked && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitReply();
          }}
          className="pt-1"
        >
          <MarkdownTextarea
            variant="compact"
            value={draft}
            onChange={setDraft}
            onSubmit={submitReply}
            placeholder={t("social.replyPlaceholder")}
            rows={1}
            actions={
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                disabled={!check.ok || reply.isPending}
              >
                {reply.isPending ? t("social.posting") : t("social.postReply")}
              </Button>
            }
          />
        </form>
      )}
    </div>
  );
}

export function ActivityCard({
  item,
  openReplies = false,
  variant = "card",
}: {
  item: FeedItem;
  /** Start with the reply thread unfolded — the activity page's case. */
  openReplies?: boolean;
  /** `row` drops the frame and the owner, for a feed of one person's own entries inside a panel. */
  variant?: "card" | "row";
}) {
  const { t, i18n } = useTranslation();
  const [repliesOpen, setRepliesOpen] = useState(openReplies);
  const [editing, setEditing] = useState(false);
  const repliesId = useId();
  const viewer = useAuth((s) => s.viewer);
  const self = viewer !== null && viewer.id === item.user.id;
  // Pinning is a donator feature, so the toggle is offered only where it can succeed; see `lib/donator`.
  const showPin = canTogglePin(viewer, item, self);
  // `donatorLabel`, never `donatorBadge`: AniList returns the default badge for every account.
  const donator = donatorLabel(item.user);
  const { pin, subscribe, edit, erase } = useActivityPost(viewer?.id);
  const when = relTimeFromSeconds(item.createdAt, i18n.language, t("notif.now"));
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);

  return (
    <article className={cn(variant === "row" ? "py-2.5" : cardClass("flat"), "flex gap-3", variant === "card" && "p-3")}>
      {/* A row without a cover keeps its slot, so the link and like controls stand at one place down the feed. */}
      {!(item.kind === "list" && item.media?.coverImage?.large) && <span aria-hidden className="order-last w-11 shrink-0" />}
      {item.kind === "list" && item.media?.coverImage?.large && (
        <Link
          to={`/media/${item.media.id}`}
          // At the trailing edge, so every row's name and text start at one line whether or not it has a cover.
          className="order-last w-11 shrink-0 self-start overflow-hidden rounded-inner"
          title={displayTitle(item.media.title)}
        >
          {/* Veiled like every other cover, and never revealed here: the title it links to has its own reveal. */}
          <img
            src={item.media.coverImage.large}
            alt=""
            loading="lazy"
            decoding="async"
            className={cn("aspect-2/3 w-full object-cover", shouldBlur(item.media, level, blurAdult) && "veil")}
          />
        </Link>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          {variant === "row" ? (
            <span className="text-xs text-ink-500">{when}</span>
          ) : (
            <Link to={`/user/${encodeURIComponent(item.user.name)}`} className="min-w-0">
              <UserLockup
                name={item.user.name}
                src={item.user.avatar?.medium}
                size="sm"
                nameClassName="text-xs font-medium text-ink-300"
                badge={donator && <Chip tone="gold" size="xs" icon={Heart}>{donator}</Chip>}
                sub={<span className="block text-xs text-ink-600">{when}</span>}
              />
            </Link>
          )}
          <div className="flex shrink-0 items-center gap-2 coarse:gap-7">
            {self && item.kind === "text" && (
              <OwnActions kind="post" excerpt={item.text} onEdit={() => setEditing(true)} onDelete={() => erase(item.id)} />
            )}
            {/* Your own activity gets the toggle if you may pin; anyone's pinned one gets the passive marker. */}
            {showPin ? (
              <IconButton
                size="xs"
                onClick={() => pin.mutate({ id: item.id, pinned: !item.isPinned })}
                disabled={pin.isPending}
                aria-pressed={item.isPinned}
                aria-label={item.isPinned ? t("social.unpin") : t("social.pin")}
                title={item.isPinned ? t("social.unpin") : t("social.pin")}
                className={cn("-m-1.5", item.isPinned && "text-accent-400 hover:text-accent-400")}
              >
                <Pin className={cn("size-3.5", item.isPinned && "fill-current")} />
              </IconButton>
            ) : (
              item.isPinned && (
                <span title={t("social.pinned")} className="text-accent-400">
                  <Pin className="size-3.5 fill-current" />
                </span>
              )
            )}
            {self ? (
              <SiteLink url={item.siteUrl} />
            ) : (
              <PostMenu who={item.user} kind="post" url={item.siteUrl} excerpt={item.kind === "text" ? item.text : item.media && displayTitle(item.media.title)} />
            )}
          </div>
        </div>

        <div className="mt-2 text-sm text-ink-300">
          {item.kind === "list" ? (
            <ListSentence item={item} />
          ) : editing ? (
            <PostEditor text={item.text} onSave={(text) => edit(item.id, text)} onClose={() => setEditing(false)} />
          ) : (
            // Text activities are bio markdown, so the same renderer: no innerHTML and no remote images.
            <Markdown source={item.text} by={item.user} siteUrl={item.siteUrl} />
          )}
        </div>

        <div className="mt-2 flex items-center gap-1">
          <LikeButton
            id={item.id}
            type="ACTIVITY"
            likeCount={item.likeCount}
            isLiked={item.isLiked}
          />
          <button
            type="button"
            onClick={() => setRepliesOpen((v) => !v)}
            aria-expanded={repliesOpen}
            aria-controls={repliesId}
            aria-label={
t("social.repliesCount", { count: item.replyCount })
            }
            className={reactionClass(repliesOpen)}
          >
            <MessageSquare aria-hidden className="size-3.5" />
            <span className="tabular-nums">{item.replyCount}</span>
          </button>
          {viewer && variant === "card" && (
            <button
              type="button"
              onClick={() => subscribe.mutate({ id: item.id, subscribe: !item.isSubscribed })}
              disabled={subscribe.isPending}
              aria-pressed={item.isSubscribed}
              aria-label={item.isSubscribed ? t("social.unsubscribeActivity") : t("social.subscribeActivity")}
              title={item.isSubscribed ? t("social.unsubscribeActivity") : t("social.subscribeActivity")}
              className={reactionClass(item.isSubscribed, "text-accent-400")}
            >
              {item.isSubscribed ? <BellRing aria-hidden className="size-3.5" /> : <Bell aria-hidden className="size-3.5" />}
            </button>
          )}
        </div>

        {/* One request per expansion, never eagerly, or every row pays for replies nobody opened. */}
        <DisclosurePanel open={repliesOpen} id={repliesId}>
          <ActivityReplies item={item} />
        </DisclosurePanel>
      </div>
    </article>
  );
}
