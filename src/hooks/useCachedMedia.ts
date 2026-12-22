import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ListResult, MediaListEntry, MediaType } from "@/api/types";

export interface CachedMedia {
  entry: MediaListEntry;
  mediaType: MediaType;
  userId: number;
}

/** The hook's body, callable from an event handler, where a right-click or a long press has no render to hang off. */
export function findCachedMedia(
  qc: QueryClient,
  mediaId: number | undefined,
): CachedMedia | null {
  if (!mediaId) return null;

  for (const [key, data] of qc.getQueriesData<ListResult>({
    queryKey: ["mediaList"],
  })) {
    const entry = data?.lists
      .flatMap((g) => g.entries)
      .find((e) => e.mediaId === mediaId);
    if (!entry) continue;
    // `["mediaList", mediaType, userId]` — the shape every list screen builds.
    const [, mediaType, userId] = key as [string, MediaType, number];
    if (!mediaType || typeof userId !== "number") continue;
    return { entry, mediaType, userId };
  }
  return null;
}

/** The list entry for a media id from whichever list cache holds it, followed as it changes; a read, never a fetch. */
export function useCachedMedia(mediaId: number | undefined): CachedMedia | null {
  const qc = useQueryClient();
  const subscribe = useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]);
  // The entry alone is the snapshot: it keeps its identity while nothing changes, which the wrapped answer does not.
  useSyncExternalStore(subscribe, () => findCachedMedia(qc, mediaId)?.entry ?? null);
  return findCachedMedia(qc, mediaId);
}
