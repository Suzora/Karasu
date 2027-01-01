import { useLayoutEffect, useRef, useState } from "react";
import EventShape from "@/components/EventShape";
import { useElementSize } from "@/hooks/useElementSize";
import { useFestiveDay } from "@/hooks/useFestiveDay";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { cycleFrames, pieces, placeAt, SCENE_MS, sceneRate, SCENES, sceneSpent, sceneTime, spendScene } from "@/lib/eventScene";
import { animate } from "@/lib/motion";
import { useTheme } from "@/stores/theme";

const TICK_MS = 250;

/** The festive day's pieces, faint over the whole Overview: a minute of motion a day, then they rest where they are. */
export default function EventScene() {
  const { event, day, effects } = useFestiveDay();
  const scene = effects && event ? SCENES[event] : undefined;
  const reduced = useTheme((s) => s.reduceMotion);
  const count = usePhoneShell() ? 10 : 24;
  const [rested, setRested] = useState<string | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(layer);
  const placed = scene && width > 0 && height > 0;
  const all = placed ? pieces(scene, count) : [];

  useLayoutEffect(() => {
    if (!placed) return;
    setRested(null);
    if (sceneSpent(day) >= SCENE_MS) return setRested(day);
    const from = sceneTime(sceneSpent(day));
    const running = [...(layer.current?.children ?? [])].map((el, i) => {
      const { cycle, phase } = all[i];
      const run = animate(el, cycleFrames(scene.path, i, count, width, height), { duration: cycle, iterations: Infinity, easing: "linear" });
      if (run) run.currentTime = phase * cycle + from;
      return run;
    });
    if (running.every((r) => r === null)) return setRested(day);
    let last = performance.now();
    let asleep = false;
    const tick = () => {
      const now = performance.now();
      // A window nobody sees spends none of the minute.
      if (document.hidden) {
        if (!asleep) running.forEach((r) => r?.pause());
        asleep = true;
        last = now;
        return;
      }
      if (asleep) running.forEach((r) => r?.play());
      asleep = false;
      const spent = spendScene(day, now - last);
      last = now;
      const rate = sceneRate(spent);
      if (rate < 1) running.forEach((r) => r && (r.playbackRate = Math.max(rate, 0.01)));
      if (spent >= SCENE_MS) {
        running.forEach((r) => r?.pause());
        setRested(day);
        clearInterval(timer);
      }
    };
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      running.forEach((r) => r?.cancel());
    };
    // `all` is rebuilt from the same inputs on every render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, day, count, width, height, reduced]);

  if (!scene) return null;
  const rest = sceneTime(sceneSpent(day));
  return (
    <div ref={layer} aria-hidden data-event-scene={event} data-resting={rested === day ? "" : undefined} className="event-veil pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {all.map(({ shape, hue, size, cycle, phase }, i) => (
        <EventShape
          key={i}
          shape={shape}
          size={size}
          className="absolute left-0 top-0"
          style={{ color: `var(--color-event-${hue})`, ...placeAt(scene.path, i, count, (phase + rest / cycle) % 1, width, height) }}
        />
      ))}
    </div>
  );
}
