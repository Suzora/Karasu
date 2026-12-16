import { useEffect, useRef, useState } from "react";
import cover from "@/assets/screenshots/desktop/anime-grid-1440.avif";
import Crow from "@/components/Crow";
import { drawRing, give, land, look, pause, type CrowParts } from "@/lib/crow";
import { EASE, MOTION, animate, canAnimate, isNarrow } from "@/lib/motion";
import { useInView } from "@/lib/useInView";

const EPISODES = 14;

/**
 * The app's detection window over the screenshot, large enough to read: a ring draws it, the crow lands on it and the
 * progress steps on by one. It plays once per page load; without motion it stands there with the episode counted.
 */
export function Detection() {
  const card = useRef<HTMLDivElement>(null);
  const line = useRef<SVGRectElement>(null);
  const crow = useRef<CrowParts>(null);
  const seen = useInView(card, 0.9);
  const [on, setOn] = useState(false);
  const [counted, setCounted] = useState(true);

  useEffect(() => {
    const box = card.current;
    if (!seen || !box) return;
    if (!canAnimate()) {
      setOn(true);
      return;
    }
    let stale = false;
    const narrow = isNarrow();
    const play = async () => {
      setCounted(false);
      await pause(500);
      if (stale) return;
      setOn(true);
      const ms = narrow ? MOTION.ring : MOTION.ringFirst;
      const ground = box.querySelector("[data-ground]")!;
      animate(ground, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: ms * 0.45, easing: "linear", fill: "backwards" });
      box.querySelectorAll("[data-part-in]").forEach((part, i) =>
        animate(part, [{ opacity: 0, translate: "0 6px" }, { translate: "0 0" }], {
          duration: 520,
          delay: ms * 0.45 + 60 + i * 80,
          easing: EASE.calm,
          fill: "backwards",
        }),
      );
      await drawRing(line.current!, ms);
      if (stale) return;
      if (!narrow && crow.current) {
        await land(crow.current, { x: -300, y: -110 });
        if (stale) return;
        give(box);
      }
      await pause(700);
      if (stale) return;
      setCounted(true);
      await pause(900);
      if (!stale && !narrow && crow.current) await look(crow.current);
    };
    void play();
    return () => {
      stale = true;
    };
  }, [seen]);

  const watched = counted ? 1 : 0;
  return (
    <div ref={card} data-on={on || undefined} lang="en" aria-hidden="true" className="detection relative w-80 max-w-full">
      <div data-ground="" className="absolute inset-0 rounded-panel border border-hair bg-surface-900 shadow-float" />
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
      <div className="relative p-3">
        <p data-part-in="" className="flex items-center gap-2 text-xs font-medium text-accent-400">
          <span className="size-1.5 animate-blip rounded-full bg-accent-500" />
          Now playing · mpv
        </p>
        <div className="mt-2.5 flex gap-3">
          {/* The first cover of the screenshot behind it, cut out of the same file. */}
          <div
            data-part-in=""
            className="h-24 w-16 shrink-0 rounded-inner bg-surface-800"
            style={{ backgroundImage: `url(${cover})`, backgroundSize: "640px auto", backgroundPosition: "-203px -53px" }}
          />
          <div data-part-in="" className="min-w-0 flex-1">
            <p className="truncate font-brand text-sm font-semibold text-ink-100">Mushoku Tensei: Jobless Reincarnation</p>
            <p className="mt-0.5 text-xs text-ink-300">S3 · E1</p>
            <p className="mt-3 text-xs tabular-nums text-ink-500">
              Your progress:{" "}
              <span key={watched} className={counted && on ? "inline-block animate-roll-in text-ink-100" : "inline-block text-ink-100"}>
                {watched}
              </span>{" "}
              / {EPISODES}
            </p>
            <div className="mt-1.5 flex gap-px">
              {Array.from({ length: EPISODES }, (_, i) => (
                <span
                  key={i < watched ? `${i}-done` : i}
                  className={i < watched ? "mark-fill h-1 flex-1 rounded-mark bg-accent-400" : "h-1 flex-1 rounded-mark bg-surface-700"}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="absolute right-14 top-0.5">
        <Crow ref={crow} scale={0.62} />
      </div>
    </div>
  );
}
