import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  deleteActivityReply,
  editActivityReply,
  saveActivityReply,
  toggleLike as toggleLikeApi,
  type ActivityReply,
  type LikeableType,
} from "@/api/social";
import { addPosted, cancelLoaded } from "@/hooks/loadedQueries";
import { patchActivity } from "@/hooks/patchActivity";
import { toggleLike as flipLike } from "@/lib/activity";
import { showToast } from "@/stores/toast";

/** `flips` names the unanswered presses a cached copy has taken; a copy read from AniList carries none. */
type LikeState = { likeCount: number; isLiked: boolean; flips?: symbol[] };
type LikeVars = { id: number; type: LikeableType; activityId?: number };

/** The like fields of a cached copy, with the gaps AniList may leave filled in. */
const likeOf = (raw: { likeCount?: number | null; isLiked?: boolean | null; flips?: symbol[] }): LikeState => ({
  likeCount: raw.likeCount ?? 0,
  isLiked: raw.isLiked === true,
  flips: raw.flips,
});

/** Likes and replies with their cache patches in one place, since they write into neighbouring keys. */
export function useSocialActions() {
  const qc = useQueryClient();
  const { t } = useTranslation();

  /** Moves one activity's like, in every feed and on its own page. */
  const patchLike = (
    id: number,
    apply: (a: LikeState) => LikeState,
  ) =>
    patchActivity(qc, id, (raw) => ({ ...raw, ...apply(likeOf(raw)) }));

  /** The same for a thread, a single cached object; keep it, or a thread like patches a same-numbered activity. */
  const patchThread = (
    id: number,
    apply: (a: LikeState) => LikeState,
  ) => {
    qc.setQueryData<{ likeCount: number; isLiked: boolean } | null>(
      ["social", "thread", id],
      (old) => (old ? { ...old, ...apply(likeOf(old)) } : old),
    );
  };

  /** The same for a reply, which lives in its own per-activity key. */
  const patchReply = (
    activityId: number,
    id: number,
    apply: (a: LikeState) => LikeState,
  ) => {
    qc.setQueryData<ActivityReply[]>(["social", "activityReplies", activityId], (old) =>
      old?.map((r) =>
        r.id === id ? { ...r, ...apply(likeOf(r)) } : r,
      ),
    );
  };

  /** The queries a like changes; none for `THREAD_COMMENT`, whose ids overlap activity ids and which `Thread.tsx` patches. */
  const likedKeys = (vars: LikeVars): QueryKey[] => {
    if (vars.type === "ACTIVITY_REPLY") return [["social", "activityReplies", vars.activityId]];
    if (vars.type === "THREAD") return [["social", "thread", vars.id]];
    if (vars.type === "ACTIVITY") return [["social", "feed"], ["social", "activities"], ["social", "activity", vars.id]];
    return [];
  };

  /** Moves the like on whichever kind of thing it is. */
  const patchLiked = (vars: LikeVars, apply: (a: LikeState) => LikeState) => {
    if (vars.type === "ACTIVITY_REPLY" && vars.activityId !== undefined) patchReply(vars.activityId, vars.id, apply);
    else if (vars.type === "THREAD") patchThread(vars.id, apply);
    else if (vars.type === "ACTIVITY") patchLike(vars.id, apply);
  };

  const like = useMutation({
    mutationFn: (vars: LikeVars) => toggleLikeApi(vars.id, vars.type),
    onMutate: async (vars) => {
      await cancelLoaded(qc, likedKeys(vars));
      const press = Symbol("like");
      patchLiked(vars, (a) => ({ ...flipLike(a), flips: [...(a.flips ?? []), press] }));
      return { press };
    },
    onSuccess: (result, vars) => {
      // AniList returns the authoritative count, so replace the guess; a race with another client resolves here.
      if (result) patchLiked(vars, () => ({ likeCount: result.likeCount, isLiked: result.isLiked, flips: undefined }));
    },
    onError: (_err, vars, ctx) => {
      // `flipLike` is its own inverse; only a copy that still carries this press takes it back.
      patchLiked(vars, (a) =>
        ctx && a.flips?.includes(ctx.press) ? { ...flipLike(a), flips: a.flips.filter((p) => p !== ctx.press) } : a,
      );
      showToast({
        kind: "error",
        text: t("social.likeFailed"),
        detail: t("social.likeFailedDetail"),
      });
    },
  });

  const reply = useMutation({
    mutationFn: (vars: { activityId: number; text: string }) =>
      saveActivityReply(vars.activityId, vars.text),
    // Deliberately not optimistic: a reply carries the user's own words, and a failure must not erase them.
    onSuccess: async (created, vars) => {
      await addPosted<ActivityReply[]>(qc, ["social", "activityReplies", vars.activityId], (old) => [...old, created]);
      // The feed's own `replyCount` has to move too, or the row keeps the old number until staleTime lapses.
      patchActivity(qc, vars.activityId, (raw) => ({ ...raw, replyCount: ((raw as { replyCount?: number | null }).replyCount ?? 0) + 1 }));
    },
    onError: (_err, vars) => {
      showToast({
        kind: "error",
        // Never the reply text; `main.tsx` funnels errors into the diagnostics report, and it must not travel.
        text: t("social.replyFailed"),
        detail: t("social.replyFailedDetail"),
        action: { label: t("common.retry"), run: () => reply.mutate(vars) },
      });
    },
  });

  const editReply = async (activityId: number, id: number, text: string) => {
    const stored = await editActivityReply(activityId, id, text);
    qc.setQueryData<ActivityReply[]>(["social", "activityReplies", activityId], (old) =>
      old?.map((r) => (r.id === id ? { ...r, text: stored } : r)),
    );
  };

  const eraseReply = async (activityId: number, id: number) => {
    await deleteActivityReply(id);
    qc.setQueryData<ActivityReply[]>(["social", "activityReplies", activityId], (old) => old?.filter((r) => r.id !== id));
    patchActivity(qc, activityId, (raw) => ({ ...raw, replyCount: Math.max(0, ((raw as { replyCount?: number | null }).replyCount ?? 0) - 1) }));
  };

  return { like, reply, editReply, eraseReply };
}
