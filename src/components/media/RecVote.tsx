import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { saveRecommendation } from "@/api/queries";
import { IconButton } from "@/components/ui/icon-button";
import { backendErrorText } from "@/lib/backendError";
import { useAuth } from "@/stores/auth";
import { showToast } from "@/stores/toast";

/** Up/down on one pairing of two titles, since that pairing is the recommendation on AniList's side. */
export function RecVote({
  seedId,
  mediaId,
  name,
  userRating,
  onVoted,
}: {
  seedId: number;
  mediaId: number;
  /** The recommended title, where several votes stand under each other and need telling apart. */
  name?: string;
  userRating: string | null;
  /** The pairing as AniList now counts it, for the caller's cached answers. */
  onVoted: (now: { rating: number | null; userRating: string | null }) => void;
}) {
  const { t } = useTranslation();
  const mode = useAuth((s) => s.mode);
  const [vote, setVote] = useState<string | null>(userRating);
  if (mode !== "anilist") return null;

  const cast = async (rating: "RATE_UP" | "RATE_DOWN") => {
    const next = vote === rating ? "NO_RATING" : rating;
    const previous = vote;
    setVote(next);
    try {
      onVoted(await saveRecommendation(seedId, mediaId, next));
    } catch (e) {
      setVote(previous);
      showToast({ kind: "error", text: t("dashboard.voteFailed"), detail: backendErrorText(e, t) });
    }
  };

  const button = (rating: "RATE_UP" | "RATE_DOWN", Icon: typeof ThumbsUp, label: string) => (
    <IconButton
      size="xs"
      onClick={() => void cast(rating)}
      aria-pressed={vote === rating}
      aria-label={name ? `${label}: ${name}` : label}
      title={label}
      className={vote === rating ? "text-accent-400 hover:text-accent-400" : undefined}
    >
      <Icon className="size-3.5" fill={vote === rating ? "currentColor" : "none"} />
    </IconButton>
  );

  return (
    // Apart by a gap, so the two touch areas around the small glyphs do not overlap.
    <span className="-my-1 flex shrink-0 items-center gap-1">
      {button("RATE_UP", ThumbsUp, t("dashboard.voteUp"))}
      {button("RATE_DOWN", ThumbsDown, t("dashboard.voteDown"))}
    </span>
  );
}
