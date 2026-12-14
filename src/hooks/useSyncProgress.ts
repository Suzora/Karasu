import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { isTauri, syncStatus } from "@/api/anilist";
import type { SyncStatus } from "@/api/types";
import { useAuth } from "@/stores/auth";
import { advanceBurst, progressView, type Burst, type ProgressView } from "@/lib/syncProgress";

/** Polled briskly while AniList work is open, so the bar moves with the answers, and lazily otherwise. */
const BUSY_POLL_MS = 600;
const IDLE_POLL_MS = 2_500;

/** The run of AniList requests in progress, read from the limiter's snapshot; it costs no AniList request. */
export function useSyncProgress(): ProgressView | null {
  const signedIn = useAuth((s) => s.mode === "anilist");
  const burst = useRef<Burst | null>(null);
  const seen = useRef(0);
  const { data, dataUpdatedAt } = useQuery<SyncStatus>({
    queryKey: ["syncStatus"],
    queryFn: syncStatus,
    enabled: signedIn && isTauri,
    refetchInterval: (q) => (q.state.data?.inFlight.length || burst.current ? BUSY_POLL_MS : IDLE_POLL_MS),
    staleTime: 0,
    retry: false,
  });
  if (!data || !signedIn) return null;
  // Each reading is folded in once, so a re-render for any other reason does not age the run.
  if (dataUpdatedAt !== seen.current) {
    seen.current = dataUpdatedAt;
    burst.current = advanceBurst(burst.current, data, dataUpdatedAt);
  }
  return progressView(burst.current, data);
}
