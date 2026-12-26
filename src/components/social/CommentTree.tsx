import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { CornerDownRight, Lock, Reply } from "lucide-react";
import type { FlatComment } from "@/lib/comments";
import { UserLockup } from "@/components/ui/user-lockup";
import { cardClass } from "@/components/ui/card";
import { Markdown } from "./Markdown";
import { relTimeFromSeconds } from "@/lib/relTime";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LikeButton, reactionClass } from "./LikeButton";
import { OwnActions, PostEditor } from "./OwnPost";
import { HiddenLine, PostMenu, SiteLink } from "./PostMenu";
import { isBlockedUser } from "@/lib/blockedUsers";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useAuth } from "@/stores/auth";

/** Comments two levels deep, in reading order; `lib/comments` did the flattening and this only draws it. */
export function CommentTree({
  comments,
  onLike,
  onReply,
  replyingTo,
  highlightId,
  own,
  children,
}: {
  comments: FlatComment[];
  /** The `?comment=` landing row; the ring is persistent because reduced motion would collapse a fade. */
  highlightId?: number;
  /** Omitted when there is nobody to like as — the button then does not exist. */
  onLike?: (c: FlatComment) => void;
  /** Opens a reply box; the caller parents to `c.rootId`, never `c.id`, or a depth-two reply vanishes. */
  onReply?: (c: FlatComment) => void;
  /** Who is reading and what their own comments may do; omitted where nothing can be changed. */
  own?: { id: number; onSave: (c: FlatComment, text: string) => Promise<unknown>; onDelete: (c: FlatComment) => Promise<unknown> };
  /** Which comment currently has the box open, if any. */
  replyingTo?: number | null;
  /** The box itself, supplied by the caller so this file stays a renderer. */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState<number | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const viewerId = useAuth((s) => s.viewer?.id);
  const blocked = useBlockedUsers((s) => s.ids);
  const [shownAnyway, setShownAnyway] = useState<ReadonlySet<number>>(new Set());

  // Once per target, not per array identity, or every like or refetch would re-scroll under the reader.
  useEffect(() => {
    if (highlightId == null) return;
    highlightRef.current?.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [highlightId]);

  return (
    <div className="space-y-3">
      {comments.map((c) => (
        <div
          key={c.id}
          ref={c.id === highlightId ? highlightRef : undefined}
          className={cn(
            cardClass(c.depth === 1 ? "sunken" : "flat"),
            "rounded-panel p-3",
            // A reply is indented and on the quieter fill, so the two levels read apart without a connector line.
            c.depth === 1 && "ml-6",
            c.id === highlightId && "border-accent-500/70 ring-1 ring-accent-500/30",
          )}
        >
          {isBlockedUser(c.user?.id, blocked) && !shownAnyway.has(c.id) ? (
            <HiddenLine kind="comment" onShow={() => setShownAnyway((old) => new Set(old).add(c.id))} />
          ) : (
          <>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {c.depth === 1 && (
                <CornerDownRight className="size-3.5 shrink-0 text-ink-600" />
              )}
              <Link
                to={`/user/${encodeURIComponent(c.user?.name ?? "")}`}
                className="min-w-0"
              >
                <UserLockup
                  name={c.user?.name ?? "—"}
                  src={c.user?.avatar?.medium}
                  size="sm"
                  nameClassName="text-xs font-medium text-ink-300"
                  sub={
                    <span className="block text-xs text-ink-600">
                      {relTimeFromSeconds(c.createdAt, i18n.language, t("notif.now"))}
                    </span>
                  }
                />
              </Link>
            </div>
            <div className="flex shrink-0 items-center gap-2 coarse:gap-7">
            {own && c.user?.id === own.id && (
              <OwnActions kind="comment" excerpt={c.comment} onEdit={() => setEditing(c.id)} onDelete={() => own.onDelete(c)} />
            )}
            {c.user && c.user.id !== viewerId ? (
              <PostMenu who={c.user} kind="comment" url={c.siteUrl} excerpt={c.comment} />
            ) : (
              c.siteUrl && <SiteLink url={c.siteUrl} />
            )}
            </div>
          </div>

          {own && editing === c.id ? (
            <PostEditor text={c.comment} onSave={(text) => own.onSave(c, text)} onClose={() => setEditing(null)} />
          ) : (
            <Markdown source={c.comment} by={c.user} className="mt-2" />
          )}

          <div className="mt-2 flex items-center gap-1">
            {onLike && (
              <LikeButton
                id={c.id}
                type="THREAD_COMMENT"
                likeCount={c.likeCount}
                isLiked={c.isLiked}
                onLike={() => onLike(c)}
              />
            )}
            {c.isLocked && (
              <span className="flex items-center gap-1 px-1.5 text-xs text-ink-600">
                <Lock aria-hidden className="size-3.5 shrink-0" />
                {t("social.repliesLocked")}
              </span>
            )}
            {onReply && !c.isLocked && (
              <button type="button" onClick={() => onReply(c)} className={reactionClass(false)}>
                <Reply aria-hidden className="size-3.5" />
                {t("social.reply")}
              </button>
            )}
          </div>

          {replyingTo === c.id && children}
          </>
          )}

          {c.hiddenReplies > 0 && c.depth === 1 && (
            <button
              onClick={() => void openUrl(c.siteUrl)}
              className="mt-2 text-xs text-accent-400 hover:underline"
            >
              {t("social.deeperReplies", { n: c.hiddenReplies })}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
