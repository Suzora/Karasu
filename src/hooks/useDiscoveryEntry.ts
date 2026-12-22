import { useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { saveListEntry } from "@/api/anilist";
import { displayTitle, type SaveEntryInput } from "@/api/types";
import type { MediaWithListStatus } from "@/api/queries";
import { useCachedList } from "@/hooks/useCachedEntry";
import { sendDetail } from "@/lib/detailEntry";
import { useListMutations } from "@/hooks/useListMutations";
import { cardEntry, sendTold, stubFromSave, subscribeTold, toldEntry } from "@/lib/sessionEntries";
import { withCompletion } from "@/lib/completion";
import { useAuth } from "@/stores/auth";
import { showToast } from "@/stores/toast";

/** A discovery card's entry and its one write path: the cached list first, then this session's word, then the stub. */
export function useDiscoveryEntry(media: MediaWithListStatus) {
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  const hasProfile = viewer !== null || mode === "local";
  const { t } = useTranslation();
  const qc = useQueryClient();
  const userId = viewer?.id ?? 0;

  // The viewer's own list, read and never fetched with an account: every in-app write keeps it in step, the response not.
  const list = useCachedList(userId, media.type);
  const listed = list?.lists.flatMap((g) => g.entries).find((e) => e.mediaId === media.id);
  const said = useSyncExternalStore(subscribeTold, () => toldEntry(userId, media.id));
  const entry = cardEntry(listed, said, media.mediaListEntry);
  const { save } = useListMutations(userId, media.type);

  // A first add goes out with the media object, which a new local entry needs and the list hook's save does not carry.
  const add = useMutation({
    mutationFn: (input: SaveEntryInput) => saveListEntry(input, media),
    // Shown at once, so a later step counts from this one and the answer to an earlier save cannot set it back.
    onMutate: (input) => ({
      told: sendTold(userId, media.id, media.mediaListEntry, input),
      page: sendDetail(qc, media.id, input),
    }),
    onSuccess: (result, input, sent) => {
      // Only this card's collection: saving an anime cannot change the manga list, and the broad key refetched both.
      qc.invalidateQueries({ queryKey: ["mediaList", media.type] });
      sent.told.land(result.entry, () => stubFromSave(input, result.entry));
      sent.page.land(result.entry);
    },
    onError: (_err, _input, sent) => {
      sent?.told.fail();
      sent?.page.fail();
      showToast({
        kind: "error",
        text: t("receipt.failed"),
        detail: `${displayTitle(media.title)} · ${t("receipt.failedDetail")}`,
      });
    },
  });

  // A listed title goes through the list's own hook, which patches the list, receipts the write and offers Undo.
  const send = (input: SaveEntryInput) => {
    if (listed) save.mutate(input);
    // Filled before `mutate`, so the entry remembered from the variables shows the totals the write carried.
    else add.mutate(withCompletion(input, media, media.type, entry?.status ?? null));
  };

  return { entry, send, busy: add.isPending || save.isPending, hasProfile };
}
