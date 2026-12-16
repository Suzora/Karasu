import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Crow from "@/components/Crow";
import { markGreeted, wasGreeted } from "@/lib/arrival";
import { fade, give, land, look, pause, type CrowParts } from "@/lib/crow";
import { EASE, animate, canAnimate } from "@/lib/motion";

const NAME = [..."KARASU"];

/** The one time the crow lands on the name, before the first screen; any key or press ends it. */
export default function Greeting() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => canAnimate() && !wasGreeted());
  const screen = useRef<HTMLDivElement>(null);
  const tagline = useRef<HTMLParagraphElement>(null);
  const crow = useRef<CrowParts>(null);

  useEffect(() => {
    const ground = screen.current;
    if (!open || !ground) return;
    markGreeted();
    let stale = false;
    let leaving = false;
    const leave = async () => {
      if (leaving) return;
      leaving = true;
      await fade(ground);
      if (!stale) setOpen(false);
    };
    const play = async () => {
      const letters = [...ground.querySelectorAll("[data-letter]")];
      const rise = [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }];
      letters.forEach((el, i) => animate(el, rise, { duration: 520, delay: 200 + i * 60, easing: EASE.calm, fill: "backwards" }));
      animate(tagline.current!, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 2500, easing: "linear", fill: "backwards" });
      await pause(700);
      if (stale || !crow.current) return;
      await land(crow.current, { x: -330, y: -90 }, 1600);
      if (stale) return;
      // The bird hangs on the letter, so moving the letter moves both.
      give(letters[letters.length - 1]);
      await pause(900);
      if (stale) return;
      await look(crow.current);
      await pause(600);
      if (!stale) await leave();
    };
    void play();
    window.addEventListener("keydown", leave);
    window.addEventListener("pointerdown", leave);
    return () => {
      stale = true;
      window.removeEventListener("keydown", leave);
      window.removeEventListener("pointerdown", leave);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div ref={screen} aria-hidden className="absolute inset-0 z-30 grid place-items-center overflow-hidden bg-surface-950">
      <div className="text-center">
        <div className="font-brand text-hero font-semibold tracking-wordmark text-ink-100 md:text-hero-lg">
          {NAME.map((letter, i) => (
            <div key={i} data-letter="" className="relative inline-block">
              {letter}
              {i === NAME.length - 1 && (
                <div className="absolute left-1/2 top-[0.2em] tracking-normal">
                  <Crow ref={crow} scale={0.72} />
                </div>
              )}
            </div>
          ))}
        </div>
        <p ref={tagline} className="mt-3 text-sm text-ink-500">
          {t("about.tagline")}
        </p>
      </div>
    </div>
  );
}
