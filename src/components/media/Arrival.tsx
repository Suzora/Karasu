import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import Crow from "@/components/Crow";
import Feather from "@/components/Feather";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { announce, arrivalKey, claimCrow, isAnnounced } from "@/lib/arrival";
import { drawRing, fade, give, land, look, pause, sink, type CrowParts } from "@/lib/crow";
import { EASE, MOTION, animate, canAnimate } from "@/lib/motion";
import type { NowPlaying } from "@/stores/nowPlaying";

type Visitor = "crow" | "feather" | null;

/** How far from the card's right edge the visitor comes down. */
const PERCH = 52;

/** Whether a card that mounts now is about to be announced, and so leaves its plain entrance to `Arrival`. */
export function useArrives(playing: NowPlaying | null): boolean {
  const [arrives] = useState(() => canAnimate() && !isAnnounced(arrivalKey(playing)));
  return arrives;
}

/** The ring around a recognised playback and what comes down on it, in a layer over the card so nothing clips it. */
export default function Arrival({ card, playing }: { card: RefObject<HTMLElement | null>; playing: NowPlaying }) {
  const phone = usePhoneShell();
  const key = arrivalKey(playing);
  const mounted = useRef(false);
  const [scene, setScene] = useState<{ key: string; visitor: Visitor; fills: boolean } | null>(null);

  useEffect(() => {
    const fills = !mounted.current;
    mounted.current = true;
    if (key === null || isAnnounced(key)) return;
    announce(key);
    if (!canAnimate()) return;
    setScene({ key, visitor: phone ? null : claimCrow() ? "crow" : "feather", fills });
  }, [key, phone]);

  if (!scene) return null;
  return createPortal(
    <Scene key={scene.key} card={card} visitor={scene.visitor} fills={scene.fills} onDone={() => setScene(null)} />,
    document.body,
  );
}

function Scene({ card, visitor, fills, onDone }: { card: RefObject<HTMLElement | null>; visitor: Visitor; fills: boolean; onDone: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const line = useRef<SVGRectElement>(null);
  const crow = useRef<CrowParts>(null);
  const feather = useRef<SVGSVGElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const box = card.current;
    const over = layer.current;
    if (!box || !over) return;
    let stale = false;
    // The card may be dragged, grow with its cover or scroll with the rail while something sits on it.
    let frame = 0;
    const follow = () => {
      const { left, top, width, height } = box.getBoundingClientRect();
      over.style.transform = `translate(${left}px, ${top}px)`;
      over.style.width = `${width}px`;
      over.style.height = `${height}px`;
      frame = requestAnimationFrame(follow);
    };
    follow();

    const play = async () => {
      const ms = visitor === "crow" ? MOTION.ringFirst : MOTION.ring;
      if (fills) fillCard(box, ms * 0.45);
      await drawRing(line.current!, ms);
      if (stale) return;
      if (visitor === "crow" && crow.current) {
        await land(crow.current, { x: -280, y: -100 });
        if (stale) return;
        give(box, crow.current.root);
        await pause(1000);
        await look(crow.current);
        await pause(MOTION.stay);
        if (!stale) await fade(crow.current.root);
      } else if (visitor === "feather" && feather.current) {
        await sink(feather.current, 150);
        await pause(MOTION.stay);
        if (!stale) await fade(feather.current);
      } else await pause(500);
      if (!stale) done.current();
    };
    void play();
    return () => {
      stale = true;
      cancelAnimationFrame(frame);
    };
  }, [card, visitor, fills]);

  return (
    <div ref={layer} aria-hidden className="pointer-events-none fixed left-0 top-0 z-30">
      <svg className="absolute inset-0 size-full overflow-visible text-accent-400">
        <rect
          ref={line}
          x="1"
          y="1"
          style={{ width: "calc(100% - 2px)", height: "calc(100% - 2px)", rx: "calc(var(--radius-panel) - 1px)" }}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100 200"
          opacity={0}
        />
      </svg>
      {visitor === "crow" && (
        <div className="absolute top-0.5" style={{ right: PERCH }}>
          <Crow ref={crow} scale={0.5} />
        </div>
      )}
      {visitor === "feather" && (
        <Feather ref={feather} scale={0.5} className="absolute -top-5 text-accent-400 opacity-0" style={{ right: PERCH }} />
      )}
    </div>
  );
}

/** The card's ground, then its parts one after another, while the ring closes around them. */
function fillCard(box: HTMLElement, delay: number) {
  const clear = { backgroundColor: "transparent", borderColor: "transparent", boxShadow: "0 0 0 transparent" };
  animate(box, [clear, {}], { duration: 500, delay, easing: "linear", fill: "backwards" });
  [...box.children].forEach((part, i) =>
    animate(part, [{ opacity: 0, translate: "0 6px" }, { translate: "0 0" }], {
      duration: 520,
      delay: delay + 60 + i * 80,
      easing: EASE.calm,
      fill: "backwards",
    }),
  );
}
