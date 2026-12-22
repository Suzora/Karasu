import { useCallback, useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { prefersReducedMotion } from "@/lib/motion";
import { rememberOpenedCover } from "@/lib/openedCover";
import { LID_ATTR, closeBook, prepareOpening, prepareWing, releaseLayers, type Card } from "@/lib/pageMove";
import { canViewTransition, usePlatform } from "@/stores/platform";

/** Marks the cover a title opens from. */
export const HERO_ATTR = "data-hero-cover";

/** The longest the new snapshot waits for the route to commit; past it the browser would abandon the transition anyway. */
const COMMIT_WAIT_MS = 1500;
/** A title's route, the one page a cover opens. */
const TITLE_ROUTE = /^\/(?:media|anime)\/\d+$/;

/** Resolves when the router has committed the route a move asked for; one move runs at a time. */
let committed: (() => void) | null = null;
/** Takes down what the running move put up, so a second one never starts among the first one's leftovers. */
let clearMove: (() => void) | null = null;

type Move = "wing" | "open" | "close";

const path = () => location.hash.slice(1) || "/";
/** The phone's shell, whose page change stays a crossfade. */
const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

/** Whether this engine, this device and this user get a drawn page change at all. */
function canMove(): boolean {
  return (
    typeof document.startViewTransition === "function" &&
    !prefersReducedMotion() &&
    // Read at the click, not at mount: the platform answers after the first render.
    canViewTransition(usePlatform.getState().info)
  );
}

/** Runs `go` in a View Transition: `land` sets the new page up before its snapshot, `run` moves it until `ended`. */
function runMove(move: Move | null, go: () => void, land: () => void, run: (ended: () => boolean) => void | Promise<void>, clear: () => void): void {
  clearMove?.();
  const html = document.documentElement;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clear();
    releaseLayers();
    if (clearMove === finish) {
      clearMove = null;
      delete html.dataset.move;
    }
  };
  clearMove = finish;
  if (move) html.dataset.move = move;
  const transition = document.startViewTransition(async () => {
    await new Promise<void>((resolve) => {
      committed = resolve;
      go();
      window.setTimeout(resolve, COMMIT_WAIT_MS);
    });
    // The new page arrives with the move, so its own settling would be a second arrival on top.
    const page = document.getElementById("main");
    if (move && page) page.style.animation = "none";
    if (!done) land();
  });
  // Keep the `ready` handler; a skipped transition rejects both promises, and an unhandled one is a console error.
  transition.ready.then(() => (done ? undefined : run(() => done))).catch(() => {});
  transition.finished.finally(finish).catch(() => {});
}

/** The clicked link's cover as it stands, unless it is veiled: a veiled one must not open by itself. */
function cardIn(anchor: Element, to: string): (Card & { el: HTMLElement }) | null {
  if (!TITLE_ROUTE.test(to)) return null;
  const el = anchor.querySelector<HTMLImageElement>(`[${HERO_ATTR}]`);
  if (!el || el.classList.contains("veil") || !el.complete || el.naturalWidth === 0) return null;
  return { el, src: el.currentSrc || el.src, box: el.getBoundingClientRect() };
}

/** Wraps in-app navigation in a View Transition by intercepting clicks; the new snapshot waits for the route's commit. */
export function useViewTransitions(routeReady: (to: string) => boolean = () => true) {
  const navigate = useNavigate();
  const { key: routeKey } = useLocation();
  // The router commits inside `startTransition`, which `flushSync` cannot hurry, so the callback waits for this instead.
  useLayoutEffect(() => {
    committed?.();
    committed = null;
  }, [routeKey]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // Anything but a plain left click belongs to the browser (new windows, the Linux middle-click paste).
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const anchor = (e.target as Element | null)?.closest?.("a");
      const href = anchor?.getAttribute("href");
      // In-app routes only; under the hash router anything not `#/…` is an external link the opener handles.
      if (!anchor || !href?.startsWith("#/")) return;
      if (anchor.target && anchor.target !== "_self") return;
      // A link that closes its overlay before it navigates does the navigating itself; taking it over would push twice.
      if (anchor.hasAttribute("data-own-navigation")) return;

      const to = href.slice(1);
      if (to === path()) return;

      const card = cardIn(anchor, to);
      // Kept without a transition too: the page shows the cover it was opened by while it loads.
      if (TITLE_ROUTE.test(to)) rememberOpenedCover(to, card?.src ?? null);

      // With motion off this must not intercept at all, so check before taking the click over.
      if (!canMove()) return;
      // A page whose chunk is not in yet would snapshot an empty pane, so that first visit navigates plainly.
      if (!routeReady(to)) return;

      e.preventDefault();
      const go = () => void navigate(to);
      const phone = isPhone();
      if (card) {
        let opening: ReturnType<typeof prepareOpening> = null;
        // Its own layer for the old snapshot, so the page behind shows a gap where the lid was lifted from.
        card.el.style.viewTransitionName = "karasu-card";
        const land = () => void (opening = prepareOpening(card, phone));
        runMove("open", go, land, () => opening?.run(), () => {
          card.el.style.viewTransitionName = "";
          opening?.clear();
        });
      } else if (phone) {
        runMove(null, go, () => {}, () => {}, () => {});
      } else {
        let wing: ReturnType<typeof prepareWing> | null = null;
        runMove("wing", go, () => void (wing = prepareWing()), () => wing?.run(), () => wing?.clear());
      }
    };

    // Keep the capture phase; in bubble phase `<Link>` has already navigated and this listener bails every time.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate, routeReady]);
}

/** Back, for the pages that carry a button for it; a title closes into the cover it was opened from where that shows. */
export function useGoBack(): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    const route = path();
    const page = document.getElementById("main");
    const cover = page?.querySelector(`[${LID_ATTR}]`);
    const go = () => void navigate(-1);
    if (!page || !cover || !TITLE_ROUTE.test(route) || isPhone() || !canMove()) return go();
    const coverBox = cover.getBoundingClientRect();
    const pageBox = page.getBoundingClientRect();
    let clear = () => {};
    runMove("close", go, () => {}, (ended) => closeBook(route, coverBox, pageBox, (c) => (clear = c), ended), () => clear());
  }, [navigate]);
}
