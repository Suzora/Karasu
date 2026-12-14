/** How far a run of AniList requests has got, read off the limiter's local snapshot so it costs no request itself. */

import type { SyncStatus } from "@/api/types";

/** One run of requests, from the first one seen in flight until the last answer has lingered on screen. */
export interface Burst {
  /** The newest finished request's sequence number when the run began; every answer past it belongs to the run. */
  fromSeq: number;
  /** The most requests the run has been seen to hold, answered and open together; it only grows. */
  total: number;
  /** When the run's oldest request began, in the poll's clock. */
  startedAt: number;
  /** When the run was first seen with nothing open, or null while it works. */
  idleSince: number | null;
  /** Whether the run ever earned the screen, so a quick one never flashes a "done". */
  shown: boolean;
}

/** How long a finished run stays on screen, full, before it goes. */
export const LINGER_MS = 1_200;

/** How long a lone request may take before it is worth showing; a cached answer is back well inside it. */
export const SHOW_AFTER_MS = 800;

export type ProgressPhase = "working" | "waiting" | "limited" | "done";

export interface ProgressView {
  phase: ProgressPhase;
  done: number;
  total: number;
  /** The share answered, 0 to 1. */
  fill: number;
  /** How long the current wait has left, in the waiting and limited phases. */
  waitMs: number | null;
  /** The source of the oldest request on the wire, for the label. */
  source: string | null;
}

function newestSeq(status: SyncStatus): number {
  return status.recent[0]?.seq ?? 0;
}

function busy(status: SyncStatus): boolean {
  return status.inFlight.length > 0;
}

/** Folds one poll's reading into the run; a gap shorter than `LINGER_MS` between two requests stays one run. */
export function advanceBurst(prev: Burst | null, status: SyncStatus, now: number): Burst | null {
  const newest = newestSeq(status);
  const open = status.inFlight.length;
  const oldest = status.inFlight.reduce((m, r) => Math.max(m, r.startedAgoMs), 0);
  if (!busy(status)) {
    if (!prev) return null;
    const idleSince = prev.idleSince ?? now;
    if (now - idleSince >= LINGER_MS) return null;
    return { ...prev, idleSince, total: Math.max(prev.total, newest - prev.fromSeq) };
  }
  const base: Burst = prev ?? { fromSeq: newest, total: 0, startedAt: now - oldest, idleSince: null, shown: false };
  const total = Math.max(base.total, Math.max(0, newest - base.fromSeq) + open);
  const held = status.inFlight.some((r) => r.waiting) || status.rate.throttledForMs != null;
  const shown = base.shown || total >= 2 || held || now - base.startedAt >= SHOW_AFTER_MS;
  return { ...base, total, idleSince: null, shown };
}

/** What the indicator draws for the run, or null when there is nothing worth showing. */
export function progressView(burst: Burst | null, status: SyncStatus): ProgressView | null {
  if (!burst || !burst.shown) return null;
  const done = Math.max(0, newestSeq(status) - burst.fromSeq);
  const total = Math.max(burst.total, done + status.inFlight.length, 1);
  if (!busy(status)) return { phase: "done", done, total: Math.max(total, done), fill: 1, waitMs: null, source: null };
  const fill = Math.min(1, done / total);
  const { throttledForMs, throttleKind } = status.rate;
  if (throttledForMs != null && throttleKind === "retryAfter") {
    return { phase: "limited", done, total, fill, waitMs: throttledForMs, source: null };
  }
  const onWire = status.inFlight.filter((r) => !r.waiting);
  if (onWire.length === 0 && throttledForMs != null) {
    return { phase: "waiting", done, total, fill, waitMs: throttledForMs, source: null };
  }
  const pool = onWire.length > 0 ? onWire : status.inFlight;
  const oldest = pool.reduce((a, b) => (b.startedAgoMs > a.startedAgoMs ? b : a));
  return { phase: "working", done, total, fill, waitMs: null, source: oldest.source };
}
