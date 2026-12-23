import { maxProgress, type MediaListEntry } from "@/api/types";
import { nextUnit } from "@/lib/actions";

/** The row button's face of the shared rule; the menu and the sheet resolve it through `lib/actions` directly. */
export function canIncrement(entry: MediaListEntry) {
  return nextUnit(entry.status, entry.progress, maxProgress(entry.media)) !== null;
}

/** What the row's +1 writes; at the end the button is disabled, so the number there never leaves. */
export function nextProgress(entry: MediaListEntry) {
  return nextUnit(entry.status, entry.progress, maxProgress(entry.media)) ?? entry.progress;
}

// Progress dropdowns only up to this length; long-runners keep +1 and the modal instead of a huge dropdown.
export const PROGRESS_DROPDOWN_LIMIT = 600;
