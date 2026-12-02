import { useTranslation } from "react-i18next";
import { Check, Clock, UserMinus, UserPlus, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/stores/auth";
import { useFollow } from "@/hooks/useFollow";
import { followState, isSelf, type FollowFlags } from "@/lib/follows";
import { useState } from "react";

/** Follow, unfollow or withdraw a request wherever a user appears; renders nothing when there is nobody to follow as. */
export function FollowButton({
  userId,
  name,
  flags,
  size = "sm",
  asksFirst = false,
}: {
  userId: number;
  name: string;
  flags: FollowFlags;
  size?: "sm" | "control";
  /** The profile takes follow requests, so the idle button says it asks rather than follows. */
  asksFirst?: boolean;
}) {
  const { t } = useTranslation();
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  const follow = useFollow();
  const [hot, setHot] = useState(false);

  if (mode !== "anilist" || !viewer || isSelf(viewer.id, userId)) return null;

  const state = followState(flags);
  const following = state === "following";
  const requested = state === "requested";
  const showUndo = (following || requested) && hot;

  return (
    <Button
      variant={following || requested ? "outline" : "default"}
      size={size}
      disabled={follow.isPending}
      onClick={() => follow.mutate({ userId, name, withdraw: requested })}
      onMouseEnter={() => setHot(true)}
      onMouseLeave={() => setHot(false)}
      onFocus={() => setHot(true)}
      onBlur={() => setHot(false)}
      // The accessible name must be the action, not the state: "Following" read aloud implies pressing would follow.
      aria-label={
        following
          ? t("social.unfollowAria", { name })
          : requested
            ? t("social.withdrawRequestAria", { name })
            : asksFirst
              ? t("social.requestFollowAria", { name })
              : t("social.followAria", { name })
      }
      className="shrink-0"
    >
      {showUndo && following ? (
        <>
          <UserMinus className="size-3.5" /> {t("social.unfollow")}
        </>
      ) : showUndo ? (
        <>
          <UserX className="size-3.5" /> {t("social.withdrawRequest")}
        </>
      ) : following ? (
        <>
          <Check className="size-3.5" /> {t("social.following")}
        </>
      ) : requested ? (
        <>
          <Clock className="size-3.5" /> {t("social.requested")}
        </>
      ) : asksFirst ? (
        <>
          <UserPlus className="size-3.5" /> {t("social.requestFollow")}
        </>
      ) : (
        <>
          <UserPlus className="size-3.5" /> {t("social.follow")}
        </>
      )}
    </Button>
  );
}
