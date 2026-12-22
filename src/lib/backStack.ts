/** The back gesture closes overlays: one same-URL history entry per overlay, unwound on any close so it is net zero. */

export interface HistoryLike {
  pushState(data: unknown, unused: string): void;
  back(): void;
  go(delta: number): void;
  readonly state: unknown;
}

/** Closes an overlay on Back; `false` says it stays open, so its history entry has to come back. */
export type BackClose = () => unknown;

interface Entry {
  token: number;
  close: BackClose;
  /** The overlay is gone, whatever its `close` answered. */
  released?: boolean;
  /** Released while an entry above it stood: its history entry waits for that one's unwind to take it too. */
  buried?: boolean;
  /** Has its history entry; false while an unwind is still due, which would take a fresh entry instead of its own. */
  pushed: boolean;
  /** Where the page it covers stands. */
  position: number;
}

const tokenOf = (state: unknown): unknown =>
  typeof state === "object" && state !== null ? (state as { karasuBack?: unknown }).karasuBack : undefined;

const isOurs = (state: unknown, token: number): boolean => tokenOf(state) === token;

/** The router's own position of an entry, which an overlay's entry shares with the page it covers. */
const positionOf = (state: unknown): number => {
  const idx = typeof state === "object" && state !== null ? (state as { idx?: unknown }).idx : undefined;
  return typeof idx === "number" ? idx : NaN;
};

export function createBackStack(h: HistoryLike) {
  const stack: Entry[] = [];
  let nextToken = 1;
  let swallow = 0;
  /** Entries a page was opened over; they cannot be taken out from under it, so Back and forward step over them. */
  const stale = new Set<unknown>();
  let position = NaN;
  let stepping = 0;
  const settled: (() => void)[] = [];
  const isSettled = () => swallow === 0 && stack.length === 0;
  const flush = () => {
    while (isSettled() && settled.length > 0) settled.shift()!();
  };
  const push = (entry: Entry) => {
    // The covered entry's router state rides along, so a stale overlay entry reads as that page and not as a new one.
    const covered = typeof h.state === "object" && h.state !== null ? h.state : {};
    h.pushState({ ...covered, karasuBack: entry.token }, "");
    entry.pushed = true;
    entry.position = positionOf(covered);
  };
  // The entries released beneath the one just unwound go with it, in one traversal and so one popstate to swallow.
  const unwindBuried = (): Entry[] => {
    const gone: Entry[] = [];
    while (stack.length > 0 && stack[stack.length - 1].buried) gone.push(stack.pop()!);
    return gone;
  };
  // Only where a page really stands above them; stepping over the last entry would wait for a popstate that never comes.
  const leaveBehind = (gone: Entry[]) => {
    const now = positionOf(h.state);
    for (const entry of gone) if (now > entry.position) stale.add(entry.token);
    position = now;
  };
  /** Moves on from an entry left behind, in the direction the user came from; true while that is under way. */
  const stepOver = (): boolean => {
    const from = position;
    position = positionOf(h.state);
    if (!stale.has(tokenOf(h.state))) {
      stepping = 0;
      return false;
    }
    if (stepping === 0) stepping = from > position ? -1 : 1;
    swallow++;
    h.go(stepping);
    return true;
  };

  // What waited for the traversal: released entries unwind first, then the overlays opened meanwhile get theirs.
  const resume = () => {
    const waiting = stack.splice(stack.filter((e) => e.pushed).length);
    const top = stack[stack.length - 1];
    const current = top !== undefined && isOurs(h.state, top.token);
    const gone = unwindBuried();
    stack.push(...waiting);
    if (gone.length > 0 && current) {
      swallow++;
      h.go(-gone.length);
    } else {
      if (gone.length > 0) leaveBehind(gone);
      waiting.forEach(push);
    }
  };

  return {
    /** Called when an overlay opens; the returned release is a no-op after a back-close, so cleanup may call it anyway. */
    register(close: BackClose): () => void {
      const entry: Entry = { token: nextToken++, close, pushed: false, position: NaN };
      // A traversal lands after this task, so an entry pushed before it would be the one it removes.
      if (swallow === 0) push(entry);
      stack.push(entry);
      return () => {
        entry.released = true;
        const i = stack.indexOf(entry);
        if (i === -1 || entry.buried) return; // already closed by the back gesture, or waiting under another
        if (!entry.pushed) {
          stack.splice(i, 1);
        } else if (swallow > 0) {
          // The current entry is still the one being unwound, so this one goes once that has landed.
          entry.buried = true;
        } else if (isOurs(h.state, entry.token)) {
          stack.splice(i, 1);
          const steps = 1 + unwindBuried().length;
          swallow++;
          if (steps === 1) h.back();
          else h.go(-steps);
        } else if (stack.slice(i + 1).some((e) => !e.buried)) {
          // An overlay opened from this one is still up, so its entry is the current one and this one cannot go yet.
          entry.buried = true;
        } else {
          leaveBehind([...stack.splice(i), ...unwindBuried()]);
        }
        flush();
      };
    },

    /** Runs `fn` once no overlay holds an entry and no unwind is due, so a URL `replace` cannot overwrite one. */
    whenSettled(fn: () => void): void {
      if (isSettled()) fn();
      else settled.push(fn);
    },

    /** The single popstate listener feeds every event through here. */
    onPopState(): "closed" | "kept" | "swallowed" | "passthrough" {
      if (swallow > 0) {
        swallow--;
        if (swallow === 0 && !stepOver()) resume();
        flush();
        return "swallowed";
      }
      const top = stack.pop();
      if (top) {
        if (top.close() === false && !top.released) {
          // Forward onto the entry just left: a push without a tap would let the browser skip the page beneath on Back.
          stack.push(top);
          swallow++;
          h.go(1);
          return "kept";
        }
        position = positionOf(h.state);
        const steps = unwindBuried().length;
        if (steps > 0) {
          swallow++;
          h.go(-steps);
        }
        flush();
        return "closed";
      }
      return stepOver() ? "swallowed" : "passthrough";
    },
  };
}
