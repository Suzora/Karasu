/** A run of quick edits to one entry as one write: steps wait for a pause, and any other write takes them along. */

/** How long the editor waits after the last step before the merged write goes out. */
export const BURST_MS = 700;

export interface WriteBurst<T extends object> {
  /** Merges a patch into the pending one and sends it once no further patch has come for the wait. */
  later: (patch: T) => void;
  /** Sends the pending patch with this one on top at once, so a later key wins and nothing arrives out of order. */
  now: (patch: T) => void;
  /** Sends whatever is pending at once; nothing when nothing is. */
  flush: () => void;
  /** The patch still waiting, which is newer than anything the entry says; null when none is. */
  pending: () => T | null;
  /** Forgets what is pending and sends nothing from then on, for an entry being removed that a save would recreate. */
  drop: () => void;
}

/** A patch that only moves a count, the one kind a stepper fires in runs and the one kind worth holding back. */
export function isStep(patch: object): boolean {
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every((k) => k === "progress" || k === "progressVolumes");
}

export function writeBurst<T extends object>(send: (patch: T) => void, wait = BURST_MS): WriteBurst<T> {
  let pending: T | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dropped = false;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const flush = () => {
    stop();
    if (!pending) return;
    const patch = pending;
    pending = null;
    send(patch);
  };
  return {
    later: (patch) => {
      if (dropped) return;
      pending = { ...pending, ...patch } as T;
      stop();
      timer = setTimeout(flush, wait);
    },
    now: (patch) => {
      if (dropped) return;
      stop();
      const merged = { ...pending, ...patch } as T;
      pending = null;
      send(merged);
    },
    flush,
    pending: () => pending,
    drop: () => {
      stop();
      pending = null;
      dropped = true;
    },
  };
}
