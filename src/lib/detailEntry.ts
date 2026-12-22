import type { QueryClient } from "@tanstack/react-query";
import type { ListEntryStub, MediaDetail } from "@/api/queries";
import { holdEntry, sendEntry, type EntryFields, type EntryHome, type SentSave } from "@/lib/entrySaves";
import { entryFromEcho } from "@/lib/listEcho";

/** The entry a visited title's page holds in its own query, kept in step with every write wherever it is made. */

const show = (qc: QueryClient, mediaId: number, next: (stub: ListEntryStub | null) => ListEntryStub | null) =>
  qc.setQueryData<MediaDetail>(["mediaDetail", mediaId], (old) => {
    if (!old) return old;
    const entry = next(old.mediaListEntry);
    return entry === old.mediaListEntry ? old : { ...old, mediaListEntry: entry };
  });

const page = (qc: QueryClient, mediaId: number): EntryHome => ({
  owner: qc,
  key: String(mediaId),
  read: () => qc.getQueryData<MediaDetail>(["mediaDetail", mediaId])?.mediaListEntry,
  write: (entry) => show(qc, mediaId, () => entry),
});

/** Shows an edit on the title's page before the pause that sends it is over. */
export const holdDetail = (qc: QueryClient, mediaId: number, patch: EntryFields): void => holdEntry(page(qc, mediaId), patch);

/** Shows a save on the title's page, which its answer then confirms or takes back. */
export const sendDetail = (qc: QueryClient, mediaId: number, patch: EntryFields): SentSave => sendEntry(page(qc, mediaId), patch);

/** Gives a page that knew no entry the one a first add made; one it already shows is never replaced by an older echo. */
export function addToDetail(qc: QueryClient, mediaId: number, echo: unknown): void {
  show(qc, mediaId, (stub) => stub ?? entryFromEcho(echo));
}

/** Takes removed entries off every visited page; a removal knows the entry's id and not its title. */
export function removeFromDetail(qc: QueryClient, entryIds: ReadonlySet<number>): void {
  qc.setQueriesData<MediaDetail>({ queryKey: ["mediaDetail"] }, (old) =>
    old?.mediaListEntry && entryIds.has(old.mediaListEntry.id) ? { ...old, mediaListEntry: null } : old,
  );
}
