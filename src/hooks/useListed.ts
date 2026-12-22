import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { ListEntryStub } from "@/api/queries";
import type { MediaType } from "@/api/types";
import { useCachedList } from "@/hooks/useCachedEntry";
import { cardEntry, subscribeTold, toldEntry, toldVersion } from "@/lib/sessionEntries";
import { useAuth } from "@/stores/auth";

/** Whether a title is on the own list, answered as its card answers it, so a filter and a card's pill cannot disagree. */
export function useListed(type: MediaType) {
  const userId = useAuth((s) => s.viewer?.id) ?? 0;
  const list = useCachedList(userId, type);
  const ids = useMemo(() => new Set(list?.lists.flatMap((g) => g.entries.map((e) => e.mediaId))), [list]);
  const told = useSyncExternalStore(subscribeTold, toldVersion);
  return useCallback(
    (media: { id: number; mediaListEntry?: ListEntryStub | null }) =>
      !!cardEntry(ids.has(media.id) || undefined, toldEntry(userId, media.id), media.mediaListEntry ?? null),
    // A new version is what makes this session's word worth reading again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [ids, userId, told],
  );
}
