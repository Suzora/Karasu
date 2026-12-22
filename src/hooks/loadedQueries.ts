import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** Stops refetches that would overwrite a patch; a first load has nothing to patch, and cancelled it reads as empty. */
export async function cancelLoaded(qc: QueryClient, keys: QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => qc.cancelQueries({ queryKey, predicate: (q) => q.state.data !== undefined })));
}

/** Adds a just-posted item to a loaded query; one without data is asked again, since its answer may predate the post. */
export async function addPosted<T>(qc: QueryClient, queryKey: QueryKey, add: (old: T) => T): Promise<void> {
  await qc.cancelQueries({ queryKey, exact: true });
  if (qc.getQueryData(queryKey) === undefined) void qc.invalidateQueries({ queryKey, exact: true });
  else qc.setQueryData<T>(queryKey, (old) => old && add(old));
}
