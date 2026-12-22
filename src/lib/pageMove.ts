import { bookStart, canOpen, isInside, type Rect } from "@/lib/bookMove";
import { EASE, MOTION, animate } from "@/lib/motion";
import { pageParts } from "@/lib/pageParts";
import { wingPaths } from "@/lib/wing";

/** Marks the cover a title's page shows, which the opening lid lands on and the closing one leaves from. */
export const LID_ATTR = "data-lid";
/** A cover that has been clicked, as it stood at the click. */
export interface Card {
  box: Rect;
  src: string;
}

const NEW_PAGE = "::view-transition-new(karasu-page)";
const OLD_PAGE = "::view-transition-old(karasu-page)";
/** How long the old page waits for the list behind it to scroll back to the cover, before it simply fades. */
const CARD_WAIT_MS = 260;
/** Where the opening page has come far enough for its words to rise. */
const WORDS_AT = 0.5;

const root = () => document.documentElement;
const main = () => document.getElementById("main");

const layers = new Set<Animation>();

/** Animates one of the transition's own layers, which only the root element can address. */
function layer(pseudoElement: string, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  const animation = animate(root(), keyframes, { fill: "both", ...options, pseudoElement });
  if (animation) layers.add(animation);
  return animation;
}

/** Ends what still holds the layers: a filled animation outlives its transition and would shape the next one's. */
export function releaseLayers(): void {
  layers.forEach((animation) => animation.cancel());
  layers.clear();
}

/** How the parts of an arriving page move: the frames, when the first starts, the step to the next and their length. */
interface Arrival {
  from: Keyframe;
  to: Keyframe;
  start: number;
  step: number;
  duration: number;
  keep?: Element;
}

/** Moves the page's parts in one by one; a part that loads while they are on their way joins where it would be by now. */
function arrive(page: HTMLElement, { from, to, start, step, duration, keep }: Arrival): void {
  const began = performance.now();
  const moved = new Set<HTMLElement>();
  const releases: (() => void)[] = [];
  const join = () => {
    const elapsed = performance.now() - began;
    const parts = pageParts(page, keep?.isConnected ? keep : page.querySelector(`[${LID_ATTR}]`));
    releases.push(holdSideways(parts, page));
    parts.forEach((el, i) => {
      const delay = start + i * step - elapsed;
      // Inside or around one already on its way it would move twice over.
      if (delay < -duration || [...moved].some((m) => m.isConnected && (m.contains(el) || el.contains(m)))) return;
      moved.add(el);
      animate(el, [from, to], { duration, delay, easing: EASE.calm, fill: "backwards" });
    });
  };
  join();
  const watch = new MutationObserver(join);
  watch.observe(page, { childList: true, subtree: true });
  window.setTimeout(() => {
    watch.disconnect();
    releases.reverse().forEach((release) => release());
  }, start + duration + moved.size * step);
}

function div(className: string, style: Partial<CSSStyleDeclaration> = {}): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, style);
  return el;
}

/** Keeps a box and what it scrolls from growing a sideways scrollbar while its parts are still to the right of it. */
function holdSideways(parts: HTMLElement[], page: HTMLElement): () => void {
  const held = new Map<HTMLElement, string>();
  for (const part of parts) {
    for (let el = part.parentElement; el; el = el === page ? null : el.parentElement) {
      if (held.has(el) || getComputedStyle(el).overflowY === "visible") continue;
      held.set(el, el.style.overflowX);
      el.style.overflowX = "hidden";
    }
  }
  return () => held.forEach((was, el) => (el.style.overflowX = was));
}

/** The wing's feathers, laid over the page before the new snapshot is taken; returns what starts and what removes it. */
export function prepareWing(): { run: () => void; clear: () => void } {
  const page = main();
  if (!page) return { run: () => {}, clear: () => {} };
  const { x, y, width, height } = page.getBoundingClientRect();
  const paths = wingPaths(width, height);
  const wing = div("karasu-wing", { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  const soft = div("karasu-wing-soft", { clipPath: paths.soft[0] });
  const full = div("karasu-wing-full", { clipPath: paths.full[0] });
  wing.append(soft, full);
  document.body.append(wing);
  return {
    run() {
      const options = { duration: MOTION.wing, easing: EASE.glide };
      layer(NEW_PAGE, paths.page.map((clipPath) => ({ clipPath })), options);
      animate(soft, paths.soft.map((clipPath) => ({ clipPath })), { ...options, fill: "both" });
      animate(full, paths.full.map((clipPath) => ({ clipPath })), { ...options, fill: "both" });
      arrive(page, {
        from: { translate: "52px 0" },
        to: { translate: "0 0" },
        start: MOTION.trailStart,
        step: MOTION.trailStep,
        duration: MOTION.trail,
      });
    },
    clear: () => wing.remove(),
  };
}

/** The lid: the cover as a board that turns on its left edge, over the spot the page's own cover has. */
function buildLid(cover: Rect, src: string) {
  const stage = div("karasu-lid-stage");
  const book = div("karasu-lid-book", {
    left: `${cover.x}px`,
    top: `${cover.y}px`,
    width: `${cover.width}px`,
    height: `${cover.height}px`,
    // The window's own corner, which is what `bookStart` counts from.
    transformOrigin: `${-cover.x}px ${-cover.y}px`,
  });
  const shade = div("karasu-lid-shade");
  const lid = div("karasu-lid");
  const front = div("karasu-lid-front", { backgroundImage: `url(${JSON.stringify(src)})` });
  lid.append(front, div("karasu-lid-back"));
  book.append(shade, lid);
  stage.append(book);
  document.body.append(stage);
  return { stage, book, shade, lid };
}

/** Seen from seven cover widths away, so a small cover turns as visibly as a large one. */
const turning = (width: number) => (deg: number) => `perspective(${Math.round(width * 7)}px) rotateY(${deg}deg)`;

/** One movement for both ways: the page grows from under the lid, and closing is the same frames run backwards. */
function moveBook(board: ReturnType<typeof buildLid>, card: Rect, cover: Rect, page: Rect, phone: boolean, closing: boolean): Promise<unknown> {
  const start = bookStart(card, cover, page);
  const full = phone ? MOTION.lidPhone : MOTION.lid;
  const options: KeyframeAnimationOptions = {
    duration: closing ? full * MOTION.lidBack : full,
    easing: EASE.glide,
    fill: "both",
    direction: closing ? "reverse" : "normal",
  };
  const turn = turning(cover.width);
  const book = closing ? OLD_PAGE : NEW_PAGE;
  const behind = closing ? NEW_PAGE : OLD_PAGE;
  layer(book, [{ transform: start.page.transform }, { transform: "translate(0px, 0px) scale(1)" }], options);
  layer(book, [{ clipPath: start.page.clip }, { clipPath: start.page.clip, offset: 0.22 }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }], options);
  layer(behind, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0.25, transform: "scale(0.97)" }], options);
  animate(board.book, [{ ...start.lid }, { translate: "0px 0px", scale: "1" }], options);
  animate(board.shade, [{ opacity: 0 }, { opacity: 0.8, offset: 0.28 }, { opacity: 0, offset: 0.8 }, { opacity: 0 }], options);
  const open = phone
    ? [{ transform: turn(0) }, { transform: turn(-26), offset: 0.55 }, { transform: turn(-26) }]
    : [{ transform: turn(0) }, { transform: turn(0), offset: 0.12 }, { transform: turn(-128), offset: 0.76 }, { transform: turn(-178) }];
  // On the two sides rather than on the lid: an opacity there would flatten it, and its back would never show.
  for (const side of board.lid.children) {
    animate(side, [{ opacity: 1 }, { opacity: 1, offset: phone ? 0.55 : 0.76 }, { opacity: 0 }], options);
  }
  const lid = animate(board.lid, open, options);
  return lid ? lid.finished.catch(() => {}) : Promise.resolve();
}

/** Opens a title from the cover that was clicked, once its page stands; null when the two cannot become one another. */
export function prepareOpening(card: Card, phone: boolean): { run: () => void; clear: () => void } | null {
  const page = main();
  const target = page?.querySelector<HTMLElement>(`[${LID_ATTR}]`);
  if (!page || !target) return null;
  const pageBox = page.getBoundingClientRect();
  const cover = target.getBoundingClientRect();
  if (!canOpen(card.box, cover) || !isInside(cover, pageBox)) return null;
  const board = buildLid(cover, card.src);
  return {
    run() {
      void moveBook(board, card.box, cover, pageBox, phone, false);
      const full = phone ? MOTION.lidPhone : MOTION.lid;
      arrive(page, {
        from: { opacity: 0, translate: "0 8px" },
        to: { opacity: 1, translate: "0 0" },
        start: full * WORDS_AT,
        step: MOTION.riseStep,
        duration: MOTION.rise,
        keep: target,
      });
    },
    clear: () => board.stage.remove(),
  };
}

/** The cover on the page Back returned to, if it is on screen: the same title, unveiled. */
function cardOf(route: string): HTMLImageElement | null {
  const page = main();
  if (!page) return null;
  const frame = page.getBoundingClientRect();
  for (const el of page.querySelectorAll<HTMLImageElement>(`a[href="#${route}"] [data-hero-cover]`)) {
    const box = el.getBoundingClientRect();
    if (box.width > 0 && isInside(box, frame) && !el.classList.contains("veil")) return el;
  }
  return null;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Closes a title back into its cover; the list scrolls back first, so the old page holds still until the cover shows. */
export async function closeBook(
  route: string,
  cover: Rect,
  page: Rect,
  onBoard: (clear: () => void) => void,
  ended: () => boolean,
): Promise<void> {
  // Any running animation keeps the transition alive while the cover is being looked for.
  const hold = layer(OLD_PAGE, [{ opacity: 1 }, { opacity: 1 }], { duration: CARD_WAIT_MS * 4 });
  const started = performance.now();
  let card = cardOf(route);
  let settled: Rect | null = null;
  while (performance.now() - started < CARD_WAIT_MS) {
    await frame();
    // Another move took over while this one waited, and nothing would take down what it put up from here on.
    if (ended()) return;
    card = cardOf(route);
    const box = card?.getBoundingClientRect() ?? null;
    // Two frames in one place, or the list is still on its way back to where it was left.
    if (box && settled && Math.abs(box.y - settled.y) < 1 && Math.abs(box.x - settled.x) < 1) break;
    settled = box;
  }
  if (!card || !canOpen(card.getBoundingClientRect(), cover)) {
    layer(OLD_PAGE, [{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.leave, easing: "linear" });
    hold?.cancel();
    return;
  }
  const shown = card;
  const board = buildLid(cover, shown.currentSrc || shown.src);
  // The lid is the cover until it lies in its place again.
  shown.style.visibility = "hidden";
  onBoard(() => {
    shown.style.visibility = "";
    board.stage.remove();
  });
  const done = moveBook(board, shown.getBoundingClientRect(), cover, page, false, true);
  hold?.cancel();
  await done;
}
