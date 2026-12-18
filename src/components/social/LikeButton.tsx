import { useTranslation } from "react-i18next";
import { Heart } from "lucide-react";
import type { LikeableType } from "@/api/social";
import { useSocialActions } from "@/hooks/useSocialActions";
import { useAuth } from "@/stores/auth";
import { LikersButton } from "./Likers";
import { cn } from "@/lib/utils";

/** The look of a row's small reaction (a like, a reply count, Reply): a pill that presses, with a finger-sized target. */
export function reactionClass(active: boolean, activeTone = "text-ink-300"): string {
  return cn(
    "relative press coarse:hit-area flex items-center gap-1 rounded-inner px-1.5 py-0.5 text-2xs transition-surface hover:bg-surface-850",
    active ? activeTone : "text-ink-600 hover:text-ink-300",
  );
}

/** The heart and its count sit flush and do two things, so on touch each grows up and down but never over the other. */
const half = "relative press coarse:hit-area-y flex items-center rounded-inner px-1.5 py-0.5 text-2xs transition-surface hover:bg-surface-850";

/** The heart is its own receipt and undo, so only a failed like gets a toast; see `useSocialActions`. */
export function LikeButton({
  id,
  type,
  activityId,
  likeCount,
  isLiked,
  onLike,
}: {
  id: number;
  type: LikeableType;
  activityId?: number;
  likeCount: number;
  isLiked: boolean;
  /** For a caller that keeps its own cache of the thing liked; otherwise the shared like mutation runs. */
  onLike?: () => void;
}) {
  const { t } = useTranslation();
  const mode = useAuth((s) => s.mode);
  const { like } = useSocialActions();
  const count =
    likeCount > 0 ? (
      <LikersButton id={id} type={type} likeCount={likeCount} className={cn(half, "pl-1 coarse:min-w-11", !isLiked && "text-ink-600 hover:text-ink-300", isLiked && "text-danger")} />
    ) : (
      <span className="py-0.5 pl-1 pr-1.5 text-2xs tabular-nums text-ink-600">{likeCount}</span>
    );
  return (
    <span className="flex items-center">
      {/* Nothing to like as without an account, and a disabled heart is an invitation with no explanation. */}
      {mode !== "anilist" ? (
        <Heart aria-hidden className="ml-1.5 size-3.5 text-ink-600" />
      ) : (
        <button
          type="button"
          onClick={() => (onLike ? onLike() : like.mutate({ id, type, activityId }))}
          aria-pressed={isLiked}
          // The action, not the state: pressing a heart named "liked" would read as liking it.
          aria-label={isLiked ? t("social.unlike") : t("social.like")}
          className={cn(half, "pr-1 coarse:pl-3", isLiked ? "text-danger" : "text-ink-600 hover:text-ink-300")}
        >
          <Heart aria-hidden className={cn("size-3.5", isLiked && "fill-current")} />
        </button>
      )}
      {count}
    </span>
  );
}
