import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { fetchMediaList, flushQueue } from "@/api/anilist";
import type { MediaType } from "@/api/types";
import { useAuth } from "@/stores/auth";
import { showToast } from "@/stores/toast";
import { backendErrorText } from "@/lib/backendError";
import { acquire, isSyncing, release, subscribe } from "@/lib/syncLock";

/** The whole-app sync; the lists are fetched explicitly because invalidation only refetches active observers. */
export function useManualSync() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  // Shared rather than per-instance: the tray, Ctrl+R, the sidebar and the phone's pull gesture are one sync, not five.
  const syncing = useSyncExternalStore(subscribe, isSyncing, isSyncing);

  /** Local mode has nothing to sync; signed out has nobody to sync for. */
  const available = mode === "anilist" && viewer !== null;

  const sync = useCallback(async () => {
    const userId = useAuth.getState().viewer?.id;
    if (!userId || !acquire()) return;
    try {
      // Drain first, so the lists fetched next already carry the queued edits; the order here is deliberate.
      const flush = await flushQueue().then(
        () => null,
        (e: unknown) => ({ error: e }),
      );
      // Before the lists: Rust asks for their scores in the stored viewer's format, which may have changed on anilist.co.
      const account = await useAuth.getState().refreshViewer().then(
        () => null,
        (e: unknown) => ({ error: e }),
      );
      await Promise.all(
        (["ANIME", "MANGA"] as MediaType[]).map((type) =>
          qc.fetchQuery({
            queryKey: ["mediaList", type, userId],
            queryFn: () => fetchMediaList(userId, type, { force: true }),
            staleTime: 0,
          }),
        ),
      );
      // Thrown only now, so an account that cannot be read does not keep the lists from being fetched.
      if (account) throw account.error;
      // The lists just fetched stay out of the invalidation, or an open list page refetches them at once.
      await qc.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== "mediaList",
      });
      // Said only when the rest went through: a lost connection fails the fetches too, and their toast is the one to show.
      if (flush) showToast({ kind: "error", text: t("sync.queueFailed"), detail: backendErrorText(flush.error, t) });
    } catch (e) {
      showToast({ kind: "error", text: t("sync.failed"), detail: backendErrorText(e, t) });
    } finally {
      release();
    }
  }, [qc, t]);

  return { sync, syncing, available };
}
