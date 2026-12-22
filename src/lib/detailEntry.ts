import type { QueryClient } from "@tanstack/react-query";
import type { ListEntryStub, MediaDetail } from "@/api/queries";
import type { SaveEntryInput } from "@/api/types";
import { entryFromEcho } from "@/lib/listEcho";

/** The entry a visited title's page holds in its own query, kept in step with writes made anywhere else. */

type Patch = Partial<Omit<SaveEntryInput, "mediaId">>;

const FIELDS = ["status", "progress", "score", "repeat", "notes"] as const;

/** The stub with the fields a save names; an absent key leaves its field alone. */
export function patchStub(stub: ListEntryStub, patch: Patch): ListEntryStub {
  const named = FIELDS.filter((f) => patch[f] !== undefined).map((f) => [f, patch[f]]);
  return { ...stub, ...Object.fromEntries(named) };
}

/** The stub with a failed save's fields put back, except one that a newer write has moved on since. */
export function restoreStub(stub: ListEntryStub, patch: Patch, before: ListEntryStub): ListEntryStub {
  const mine = FIELDS.filter((f) => patch[f] !== undefined && stub[f] === patch[f]).map((f) => [f, before[f]]);
  return { ...stub, ...Object.fromEntries(mine) };
}

const update = (qc: QueryClient, mediaId: number, next: (stub: ListEntryStub | null) => ListEntryStub | null) =>
  qc.setQueryData<MediaDetail>(["mediaDetail", mediaId], (old) => {
    if (!old) return old;
    const entry = next(old.mediaListEntry);
    return entry === old.mediaListEntry ? old : { ...old, mediaListEntry: entry };
  });

/** Shows a save on the title's page, and answers how to take it back should the save fail. */
export function patchDetail(qc: QueryClient, mediaId: number, patch: Patch): () => void {
  const before = qc.getQueryData<MediaDetail>(["mediaDetail", mediaId])?.mediaListEntry;
  if (!before) return () => {};
  update(qc, mediaId, (stub) => stub && patchStub(stub, patch));
  return () => update(qc, mediaId, (stub) => stub && restoreStub(stub, patch, before));
}

/** Gives a page that knew no entry the one a first add made; one it already shows is never replaced by an older echo. */
export function addToDetail(qc: QueryClient, mediaId: number, echo: unknown): void {
  update(qc, mediaId, (stub) => stub ?? entryFromEcho(echo));
}

/** Takes removed entries off every visited page; a removal knows the entry's id and not its title. */
export function removeFromDetail(qc: QueryClient, entryIds: ReadonlySet<number>): void {
  qc.setQueriesData<MediaDetail>({ queryKey: ["mediaDetail"] }, (old) =>
    old?.mediaListEntry && entryIds.has(old.mediaListEntry.id) ? { ...old, mediaListEntry: null } : old,
  );
}
