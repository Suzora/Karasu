import { useMutation, useQueryClient, type InfiniteData, type QueryKey } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  deleteActivity,
  editTextActivity,
  lockListActivity,
  lockTextActivity,
  saveTextActivity,
  singleActivity,
  toggleActivityPin,
  toggleActivitySubscription,
  type ActivityPage,
} from "@/api/social";
import { addPosted } from "@/hooks/loadedQueries";
import { patchActivity } from "@/hooks/patchActivity";
import type { FeedItem, RawActivity } from "@/lib/activity";
import { backendErrorText } from "@/lib/backendError";
import { editableText } from "@/lib/composer";
import { feedShowsOwnPost, type Feed, type FeedKind } from "@/lib/feedView";
import { showToast } from "@/stores/toast";

/** Whether a cached query is a feed the viewer's new status update belongs to; `Social.tsx` builds the feed key. */
function showsOwnPost([, scope, id, feed, kind]: QueryKey, viewerId: number): boolean {
  if (id !== viewerId) return false;
  if (scope === "activities") return true;
  return scope === "feed" && feedShowsOwnPost({ feed: feed as Feed, kind: kind as FeedKind });
}

/** Posting and deleting a status update, the CLAUDE.md carve-out's own hook; neither is optimistic on purpose. */
export function useActivityPost(viewerId: number | undefined) {
  const qc = useQueryClient();
  const { t } = useTranslation();

  /** The cached feeds a new post belongs at the front of: the viewer's profile, and the views that show status updates. */
  const feedKeys = () =>
    viewerId === undefined
      ? []
      : qc.getQueryCache().findAll({ queryKey: ["social"] }).map((q) => q.queryKey).filter((key) => showsOwnPost(key, viewerId));

  const post = useMutation({
    mutationFn: (text: string) => saveTextActivity(text),
    onSuccess: async (created) => {
      // Pushed onto the front of the loaded pages, because `refetch` on an infinite query refetches every retained page.
      const post = { __typename: "TextActivity", ...created };
      await Promise.all(
        feedKeys().map((key) =>
          addPosted<InfiniteData<ActivityPage>>(qc, key, (old) => {
            const [first, ...rest] = old.pages;
            return first ? { ...old, pages: [{ ...first, activities: [post, ...first.activities] }, ...rest] } : old;
          }),
        ),
      );
      showToast({
        kind: "success",
        text: t("social.posted"),
        action: {
          label: t("social.deletePost"),
          run: () => remove.mutate(created.id),
        },
      });
    },
    onError: () => {
      showToast({
        kind: "error",
        // Never the post's text: `main.tsx` funnels errors into the diagnostics report a user pastes into a bug report.
        text: t("social.postFailed"),
        detail: t("social.postFailedDetail"),
      });
    },
  });

  /** Takes an own activity off AniList, then out of every cached feed. */
  const erase = async (id: number) => {
    if (!(await deleteActivity(id))) throw new Error("NOT_DELETED");
    patchActivity(qc, id, () => null);
  };

  /** Saves an own status update's new text and shows what AniList stored. */
  const edit = async (id: number, text: string) => {
    const stored = await editTextActivity(id, text);
    patchActivity(qc, id, (raw) => ({ ...raw, text: stored }));
  };

  const remove = useMutation({
    mutationFn: (id: number) => erase(id),
    onSuccess: () => {
      // No undo offered, because AniList has no way to restore a deleted activity.
      showToast({ kind: "success", text: t("social.postDeleted") });
    },
    onError: () => {
      showToast({ kind: "error", text: t("social.deleteFailed") });
    },
  });

  /** Pins or unpins an own activity in place; ordering waits for the next refetch, and a refusal shows AniList's sentence. */
  const pin = useMutation({
    mutationFn: (vars: { id: number; pinned: boolean }) =>
      toggleActivityPin(vars.id, vars.pinned),
    onSuccess: (res, vars) => {
      const isPinned = res?.isPinned ?? vars.pinned;
      patchActivity(qc, vars.id, (raw) => ({ ...raw, isPinned }));
    },
    onError: (err) => {
      showToast({
        kind: "error",
        text: t("social.pinFailed"),
        detail: backendErrorText(err, t),
      });
    },
  });

  /** Subscribes to an activity's replies or leaves them; the bell moves once AniList has answered. */
  const subscribe = useMutation({
    mutationFn: (vars: { id: number; subscribe: boolean }) => toggleActivitySubscription(vars.id, vars.subscribe),
    onSuccess: (res, vars) => {
      const isSubscribed = res?.isSubscribed ?? vars.subscribe;
      patchActivity(qc, vars.id, (raw) => ({ ...raw, isSubscribed }));
    },
    onError: (err) => showToast({ kind: "error", text: t("social.subscribeFailed"), detail: backendErrorText(err, t) }),
  });

  /** Locks or opens the replies under an own activity; a post's text goes along, read first so an edit made elsewhere stays. */
  const lock = useMutation({
    mutationFn: async ({ item, locked }: { item: FeedItem; locked: boolean }) => {
      if (item.kind === "list") return { isLocked: await lockListActivity(item.id, locked) };
      const { text } = ((await singleActivity(item.id)) ?? {}) as RawActivity;
      if (!text) throw new Error("NO_TEXT");
      return { isLocked: await lockTextActivity(item.id, editableText(text), locked), text };
    },
    onSuccess: (stored, { item }) => patchActivity(qc, item.id, (raw) => ({ ...raw, ...stored })),
    onError: (err) => showToast({ kind: "error", text: t("social.lockFailed"), detail: backendErrorText(err, t) }),
  });

  return { post, remove, erase, edit, pin, subscribe, lock };
}
