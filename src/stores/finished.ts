import { create } from "zustand";

interface FinishedStore {
  /** The title finished last, and how many were this session, so the same one finished twice is two moments. */
  last: { cover: string | null; run: number } | null;
}

export const useFinished = create<FinishedStore>(() => ({ last: null }));

/** Only for a write AniList has taken: a queued save has finished nothing yet. */
export function celebrateFinished(cover: string | null): void {
  useFinished.setState((s) => ({ last: { cover, run: (s.last?.run ?? 0) + 1 } }));
}
