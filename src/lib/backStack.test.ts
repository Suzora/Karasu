import { describe, expect, it, vi } from "vitest";
import { createBackStack, type HistoryLike } from "./backStack";

/** A browser-like history: `back()` moves the index, and the test delivers popstate by calling `stack.onPopState()`. */
function fakeHistory() {
  const entries: unknown[] = [null];
  let idx = 0;
  const h: HistoryLike = {
    pushState(data) {
      entries.splice(idx + 1);
      entries.push(data);
      idx++;
    },
    back() {
      if (idx > 0) idx--;
    },
    go(delta) {
      idx = Math.max(0, idx + delta);
    },
    get state() {
      return entries[idx];
    },
  };
  return { h, entries, index: () => idx };
}

describe("createBackStack", () => {
  it("closes the overlay on a system back and consumes only our entry", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const close = vi.fn();
    stack.register(close);
    expect(index()).toBe(1);

    h.back(); // the user's gesture
    expect(stack.onPopState()).toBe("closed");
    expect(close).toHaveBeenCalledTimes(1);
    expect(index()).toBe(0);
  });

  it("nets zero history entries when closed by other means", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const close = vi.fn();
    const release = stack.register(close);

    release(); // Escape / backdrop / action
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("swallowed");
    expect(close).not.toHaveBeenCalled();
  });

  it("the swallow is one-shot", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    stack.register(vi.fn())();
    expect(stack.onPopState()).toBe("swallowed");
    expect(stack.onPopState()).toBe("passthrough");
  });

  it("stacked overlays close one per back press, topmost first", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const closeA = vi.fn();
    const closeB = vi.fn();
    stack.register(closeA);
    stack.register(closeB);

    h.back();
    expect(stack.onPopState()).toBe("closed");
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();

    h.back();
    expect(stack.onPopState()).toBe("closed");
    expect(closeA).toHaveBeenCalledTimes(1);
  });

  it("releasing after a back-close is a no-op", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    h.back();
    stack.onPopState();
    release(); // effect cleanup after the close
    expect(index()).toBe(0);
  });

  it("a navigation that buried the entry leaves history alone on release", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    h.pushState({ usr: null, key: "route" }, ""); // the router's own push
    release();
    // Popping here would eat the router's entry, so the ours stays buried.
    expect(index()).toBe(2);
    // The later back over the buried entry is nobody's close.
    h.back();
    expect(stack.onPopState()).toBe("passthrough");
  });

  it("a back with nothing registered passes through", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    h.pushState({ usr: null, key: "route" }, "");
    h.back();
    expect(stack.onPopState()).toBe("passthrough");
  });

  it("a double back during an exit animation passes the second through", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    stack.register(vi.fn());
    h.back();
    expect(stack.onPopState()).toBe("closed");
    h.back();
    expect(stack.onPopState()).toBe("passthrough");
  });

  /** A filter chosen in a panel is written after the panel's entry is gone, or the router overwrites its marker. */
  it("runs a settled callback only after the swallowed popstate of a close", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    const write = vi.fn();
    release();
    stack.whenSettled(write);
    expect(write).not.toHaveBeenCalled();
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("swallowed");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("runs a settled callback at once when nothing is unwinding", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const write = vi.fn();
    stack.whenSettled(write);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("runs at once after a back-gesture close, whose entry the gesture already popped", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    h.back();
    expect(stack.onPopState()).toBe("closed");
    release();
    const write = vi.fn();
    stack.whenSettled(write);
    expect(write).toHaveBeenCalledTimes(1);
  });

  /** Any open overlay's entry is the current one, so a write waits until the last of them has unwound. */
  it("waits while any overlay is still open", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const outer = stack.register(vi.fn());
    const inner = stack.register(vi.fn());
    inner();
    const write = vi.fn();
    stack.whenSettled(write);
    expect(stack.onPopState()).toBe("swallowed");
    expect(write).not.toHaveBeenCalled();
    outer();
    expect(write).not.toHaveBeenCalled();
    expect(stack.onPopState()).toBe("swallowed");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("runs a waiting callback when the back gesture closes the last overlay", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    stack.register(vi.fn());
    const write = vi.fn();
    stack.whenSettled(write);
    expect(write).not.toHaveBeenCalled();
    h.back();
    expect(stack.onPopState()).toBe("closed");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("runs waiting callbacks in the order they were queued", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    const order: number[] = [];
    stack.whenSettled(() => order.push(1));
    stack.whenSettled(() => order.push(2));
    release();
    stack.onPopState();
    expect(order).toEqual([1, 2]);
  });

  /** A dialog that closes its opener and then itself, as a confirm over an editor does, must still net zero. */
  it("unwinds an entry released beneath another together with it", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const releaseEditor = stack.register(vi.fn());
    const releaseConfirm = stack.register(vi.fn());
    expect(index()).toBe(2);

    releaseEditor(); // the editor starts closing while the confirm is still up
    expect(index()).toBe(2);
    releaseConfirm();
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("swallowed");
    expect(stack.onPopState()).toBe("passthrough");
  });

  it("takes a buried entry along when the back gesture closes the one above it", () => {
    const { h, index } = fakeHistory();
    const stack = createBackStack(h);
    const editorClose = vi.fn();
    const confirmClose = vi.fn();
    const releaseEditor = stack.register(editorClose);
    stack.register(confirmClose);
    releaseEditor();

    h.back(); // the user's gesture over the confirm
    expect(stack.onPopState()).toBe("closed");
    expect(confirmClose).toHaveBeenCalledTimes(1);
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("swallowed");
    let ran = false;
    stack.whenSettled(() => (ran = true));
    expect(ran).toBe(true);
  });

  /** Nothing above it is open, so a release whose entry is not current has nothing to wait for. */
  it("drops an entry that is no longer current with nothing above it", () => {
    const { h } = fakeHistory();
    const stack = createBackStack(h);
    const release = stack.register(vi.fn());
    h.pushState({ route: "/elsewhere" }, "");
    release();
    let ran = false;
    stack.whenSettled(() => (ran = true));
    expect(ran).toBe(true);
  });

  /** The router reads a key off every entry; one left behind by a navigation must read as the page it covers. */
  it("gives an overlay entry the covered entry's router state, so a stale one is not a page of its own", () => {
    const { h, entries } = fakeHistory();
    entries[0] = { usr: null, key: "page", idx: 3 };
    const stack = createBackStack(h);
    stack.register(vi.fn());
    expect(h.state).toEqual({ usr: null, key: "page", idx: 3, karasuBack: expect.any(Number) });
    // A second overlay opened over the first still carries the page's key, under its own token.
    stack.register(vi.fn());
    expect(h.state).toMatchObject({ key: "page", idx: 3 });
    expect((h.state as { karasuBack: number }).karasuBack).not.toBe((entries[1] as { karasuBack: number }).karasuBack);
  });
});

/** A real browser's traversal lands after the calling task, at the entry it was aimed at when asked for. */
describe("createBackStack over an asynchronous history", () => {
  function asyncHistory() {
    const { h, entries, index } = fakeHistory();
    const queued: number[] = [];
    const async: HistoryLike = {
      pushState: h.pushState.bind(h),
      back: () => void queued.push(index() - 1),
      go: (delta) => void queued.push(index() + delta),
      get state() {
        return h.state;
      },
    };
    const stack = createBackStack(async);
    /** Lands every traversal asked for, each followed by its popstate, and names what the stack made of them. */
    const land = () => {
      const seen: string[] = [];
      while (queued.length > 0) {
        h.go(queued.shift()! - index());
        seen.push(stack.onPopState());
      }
      return seen;
    };
    return { stack, async, entries, index, land };
  }
  const marked = (state: unknown) => typeof state === "object" && state !== null && "karasuBack" in state;

  /** A long-press sheet that opens a dialog closes and hands over in one commit. */
  it("keeps the entry of an overlay opened in the same tick another one closes", () => {
    const { stack, async, index, land } = asyncHistory();
    const release = stack.register(vi.fn());
    const close = vi.fn();
    release();
    stack.register(close);
    expect(land()).toEqual(["swallowed"]);
    expect(index()).toBe(1);
    expect(marked(async.state)).toBe(true);

    async.back(); // the user's gesture
    expect(land()).toEqual(["closed"]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(index()).toBe(0);
  });

  it("nets zero when the overlay handed over to is closed by other means", () => {
    const { stack, index, land } = asyncHistory();
    stack.register(vi.fn())();
    const release = stack.register(vi.fn());
    land();
    release();
    expect(land()).toEqual(["swallowed"]);
    expect(index()).toBe(0);
  });

  it("never pushes an entry for an overlay that closed again before the unwind landed", () => {
    const { stack, entries, index, land } = asyncHistory();
    stack.register(vi.fn())();
    stack.register(vi.fn())();
    const write = vi.fn();
    stack.whenSettled(write);
    expect(write).not.toHaveBeenCalled();
    expect(land()).toEqual(["swallowed"]);
    expect(index()).toBe(0);
    expect(entries.filter(marked)).toHaveLength(1); // the first overlay's own, now a forward entry
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("pushes overlays that waited together in the order they opened", () => {
    const { stack, async, index, land } = asyncHistory();
    stack.register(vi.fn())();
    const closed: string[] = [];
    stack.register(() => closed.push("lower"));
    stack.register(() => closed.push("upper"));
    land();
    expect(index()).toBe(2);
    async.back();
    land();
    async.back();
    land();
    expect(closed).toEqual(["upper", "lower"]);
  });

  it("unwinds two overlays that close in the same tick, topmost first", () => {
    const { stack, index, land } = asyncHistory();
    const lower = stack.register(vi.fn());
    const upper = stack.register(vi.fn());
    upper();
    lower();
    land();
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("passthrough");
  });

  it("replaces a stack of two with one overlay and leaves one entry", () => {
    const { stack, async, index, land } = asyncHistory();
    const lower = stack.register(vi.fn());
    const upper = stack.register(vi.fn());
    const close = vi.fn();
    upper();
    lower();
    stack.register(close);
    land();
    expect(index()).toBe(1);
    async.back();
    expect(land()).toEqual(["closed"]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(index()).toBe(0);
  });

  /** A drilled-in sheet and a running merge answer a back press without closing. */
  it("keeps the entry of an overlay that stays open on Back, and closes it on the next one", () => {
    const { stack, async, index, land } = asyncHistory();
    let steps = 2;
    const close = vi.fn(() => --steps === 0);
    stack.register(close);
    async.back();
    expect(land()).toEqual(["kept", "swallowed"]);
    expect(index()).toBe(1);
    expect(marked(async.state)).toBe(true);
    async.back();
    expect(land()).toEqual(["closed"]);
    expect(close).toHaveBeenCalledTimes(2);
    expect(index()).toBe(0);
  });

  it("nets zero when an overlay that stayed open is released before its entry is back", () => {
    const { stack, async, index, land } = asyncHistory();
    const release = stack.register(() => {
      release();
      return false;
    });
    async.back();
    land();
    expect(index()).toBe(0);
    const later = stack.register(() => false);
    async.back();
    land();
    later();
    expect(land()).toEqual(["swallowed"]);
    expect(index()).toBe(0);
    expect(stack.onPopState()).toBe("passthrough");
  });

  /** A link in an overlay navigates while the overlay's entry is still the current one, so that entry ends up beneath. */
  describe("under a page opened from an overlay", () => {
    const page = (idx: number) => ({ idx, key: `page-${idx}` });
    function linked(overlays: number) {
      const history = asyncHistory();
      history.entries[0] = page(0);
      const releases = Array.from({ length: overlays }, () => history.stack.register(vi.fn()));
      history.async.pushState(page(1), "");
      releases.forEach((release) => release());
      return history;
    }

    it.each([1, 2])("steps over what %i overlay(s) left behind, both ways", (overlays) => {
      const { stack, async, index, land } = linked(overlays);
      async.back(); // the user's gesture on the new page
      land();
      expect(index()).toBe(0);
      const settled = vi.fn();
      stack.whenSettled(settled);
      expect(settled).toHaveBeenCalledTimes(1);

      async.go(1); // the mouse's forward button
      land();
      expect(async.state).toEqual(page(1));
    });

    it("gives an overlay opened after the return its own entry", () => {
      const { stack, async, index, land } = linked(1);
      async.back();
      land();
      const close = vi.fn();
      stack.register(close);
      expect(index()).toBe(1);
      async.back();
      expect(land()).toEqual(["closed"]);
      expect(close).toHaveBeenCalledTimes(1);
      expect(index()).toBe(0);
    });

    it("lets a forward press onto an overlay closed on its page pass", () => {
      const { stack, async, entries, land } = asyncHistory();
      entries[0] = page(0);
      stack.register(vi.fn())();
      land();
      async.go(1);
      expect(land()).toEqual(["passthrough"]);
    });
  });
});
