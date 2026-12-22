import type { Viewer } from "@/api/types";

/** Whether a cached account was stored by a build that did not ask for every field yet; an asked field is null, not absent. */
export function viewerLacksFields(viewer: Viewer): boolean {
  const { privacy, mediaListOptions, options } = viewer;
  if (privacy === undefined || mediaListOptions === undefined || options === undefined) return true;
  return options !== null && options.staffNameLanguage === undefined;
}
