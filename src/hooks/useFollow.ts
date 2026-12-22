import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { cancelFollowRequest, toggleFollow, type SocialUser, type UserPage, type UserProfile } from "@/api/social";
import { afterPress, fullFlags, type FollowFlags, type FullFlags } from "@/lib/follows";
import { showToast } from "@/stores/toast";
import { cancelLoaded } from "./loadedQueries";

/** The cached lists that carry people with their follow flags. */
const LIST_SCOPES = ["followers", "following", "mutual", "userSearch"] as const;
/** Every cached place a follow rewrites. */
const FOLLOW_SCOPES = ["user", ...LIST_SCOPES] as const;

/** Follow, unfollow and withdraw a request optimistically from anywhere, patching every cached place by id. */
export function useFollow() {
  const qc = useQueryClient();
  const { t } = useTranslation();

  /** Rewrites this user wherever they are cached. */
  const patch = (userId: number, apply: (flags: FollowFlags) => FullFlags) => {
    // Profiles are keyed by name, so every cached entry has to be examined for the id.
    qc.setQueriesData<UserProfile>({ queryKey: ["social", "user"] }, (old) => {
      if (!old || old.id !== userId) return old;
      return { ...old, ...apply(old) };
    });

    // Follower, following and search pages are infinite queries, so every loaded page is walked.
    for (const scope of LIST_SCOPES) {
      qc.setQueriesData<InfiniteData<UserPage>>({ queryKey: ["social", scope] }, (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) => {
          if (!page.users.some((u) => u.id === userId)) return page;
          touched = true;
          return {
            ...page,
            users: page.users.map((u: SocialUser) => (u.id === userId ? { ...u, ...apply(u) } : u)),
          };
        });
        // A new object when nothing changed would re-render every consumer of every page for no reason.
        return touched ? { ...old, pages } : old;
      });
    }
  };

  const follow = useMutation({
    mutationFn: (vars: { userId: number; name: string; withdraw?: boolean }) =>
      vars.withdraw ? cancelFollowRequest(vars.userId) : toggleFollow(vars.userId),
    onMutate: async ({ userId, withdraw }) => {
      await cancelLoaded(qc, FOLLOW_SCOPES.map((scope) => ["social", scope]));
      // Read the flags before patching, so a failure can put them back.
      const before = readFlags(qc, userId);
      patch(userId, (f) => afterPress(f, withdraw === true));
      return { before };
    },
    onSuccess: (result, { name, withdraw }) => {
      // AniList returns the authoritative flags, so replace the guess; a request instead of a follow resolves here.
      if (result) patch(result.id, () => fullFlags(result));
      const requested = result?.isFollowRequested === true && result?.isFollowing !== true;
      const text = requested
        ? t("social.followRequestedToast", { name })
        : withdraw
          ? t("social.requestWithdrawnToast", { name })
          : result?.isFollowing === true
            ? t("social.followedToast", { name })
            : t("social.unfollowedToast", { name });
      showToast({
        kind: "success",
        text,
        action: {
          label: t("receipt.undo"),
          // Undoing a request withdraws it, and undoing a withdrawal asks again through the toggle.
          run: () => follow.mutate({ userId: result.id, name, withdraw: requested }),
        },
      });
    },
    onError: (_err, vars, ctx) => {
      // The UI already showed this as done, so the rollback needs a receipt saying otherwise.
      if (ctx?.before) patch(vars.userId, () => ctx.before!);
      showToast({
        kind: "error",
        // Only the name and a generic reason; `main.tsx` funnels errors into the diagnostics report.
        text: t("social.followFailed", { name: vars.name }),
        detail: t("social.followFailedDetail"),
        action: { label: t("common.retry"), run: () => follow.mutate(vars) },
      });
    },
  });

  return follow;
}

/** The flags currently cached for a user, from wherever they appear first. */
function readFlags(qc: ReturnType<typeof useQueryClient>, userId: number): FullFlags {
  for (const [, data] of qc.getQueriesData<UserProfile>({ queryKey: ["social", "user"] })) {
    if (data && data.id === userId) return fullFlags(data);
  }
  for (const scope of LIST_SCOPES) {
    for (const [, data] of qc.getQueriesData<InfiniteData<UserPage>>({
      queryKey: ["social", scope],
    })) {
      for (const page of data?.pages ?? []) {
        const hit = page.users.find((u) => u.id === userId);
        if (hit) return fullFlags(hit);
      }
    }
  }
  return fullFlags({});
}
