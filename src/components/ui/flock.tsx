import { useLayoutEffect, useRef } from "react";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { atRest, flight, scatter } from "@/lib/flock";
import { MOTION, animate } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Half a crow from above, heading up: the bill, a broad fingered wing and the fanned tail. */
const HALF =
  "L2,-27 C5,-25 5.2,-20 4.6,-16 C9,-19 15,-25 24,-26 C37,-25 49,-12 60,10 L50,1 L55,17 L44,5 L46,20 L36,7 L35,19 L27,7 C20,5 12,6 6.5,10 C5.4,16 5,20 5.6,24 L13,42 L6.5,40 L3,44 L0,41";
const BIRD = `M0,-37 ${HALF} Z`;

/** The flights already worked out; each bird flies the same one everywhere. */
const flights = new Map<number, Keyframe[]>();
function flightOf(i: number): Keyframe[] {
  const known = flights.get(i) ?? flight(i);
  flights.set(i, known);
  return known;
}

/** A flock that circles, gathers into a wedge and lets go again; under Reduce motion it stands as the wedge. */
export function Flock({ size = "md", className }: { size?: "sm" | "md"; className?: string }) {
  const phone = usePhoneShell();
  const birds = phone || size === "sm" ? 9 : 19;
  const field = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const running = [...(field.current?.children ?? [])].flatMap((bird, i) => [
      animate(bird, flightOf(i), { duration: MOTION.flock, iterations: Infinity }),
      animate(bird.firstElementChild!.firstElementChild!, [{ transform: "scaleX(1)" }, { transform: "scaleX(0.5)" }], {
        duration: 190 + scatter(i, 2) * 130,
        delay: -scatter(i, 3) * 600,
        iterations: Infinity,
        direction: "alternate",
        easing: "ease-in-out",
      }),
    ]);
    return () => running.forEach((animation) => animation?.cancel());
  }, [birds]);

  return (
    <span aria-hidden className={cn("relative block", size === "md" ? "h-28 w-40" : "h-14 w-20", className)}>
      <span ref={field} className={cn("absolute left-1/2 top-1/2 size-0", size === "md" ? "scale-70" : "scale-40")}>
        {Array.from({ length: birds }, (_, i) => {
          const rest = atRest(i);
          return (
            <span
              key={i}
              className="absolute left-0 top-0 size-0 will-change-transform"
              style={{ transform: String(rest.transform), opacity: Number(rest.opacity) }}
            >
              <svg width="1" height="1" className="absolute left-0 top-0 overflow-visible text-accent-400">
                <g fill="currentColor">
                  <g transform={`scale(${(0.15 * (0.85 + scatter(i) * 0.35)).toFixed(3)})`}>
                    <path d={BIRD} />
                    <path d={BIRD} transform="scale(-1 1)" />
                  </g>
                </g>
              </svg>
            </span>
          );
        })}
      </span>
    </span>
  );
}
