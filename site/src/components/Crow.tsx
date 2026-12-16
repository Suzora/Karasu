// Copied from src/components/Crow.tsx; the site keeps its own copy on purpose.
import { useImperativeHandle, useRef, type Ref } from "react";
import type { CrowParts } from "@/lib/crow";
import { cn } from "@/lib/cn";

const BODY =
  "M63,1 C57,-4 51,-6 47,-7 C43,-14 32,-15 25,-9 C13,-8 -5,-8 -20,-4 L-60,-9 L-57,-3.5 L-63,0 L-57,4 L-60,9.5 L-22,8 C-8,15 14,15 28,9 C38,6.5 44,4.5 47,3.5 C53,3.5 58,2.6 63,1 Z";
const WING =
  "M21,-3 C22,-22 12,-43 -3,-64 L-8,-53 L-15,-62 L-17,-50 L-26,-56 L-25,-43 L-35,-46 L-30,-33 C-34,-25 -29,-12 -17,-3 Z";
const SITTING =
  "M37,-40.5 C32,-45 28,-47 24.5,-47.5 C21,-55 10,-56 5.5,-48 C2,-41 -5,-36 -11,-27 C-17,-18 -25,-4 -37,11 L-30,11.5 L-27,14 L-13,-3 C-6,-.5 5,-1.5 12,-8 C19.5,-15 22.5,-26 21.5,-36.5 C26,-36.5 31,-38.5 37,-40.5 Z";

/** The crow from the side, flying and sitting in one drawing; `lib/crow` moves it, and its feet stand on its origin. */
export default function Crow({ ref, scale, className }: { ref: Ref<CrowParts | null>; scale: number; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => {
    const part = (name: string) => root.current!.querySelector(`[data-part="${name}"]`)!;
    return { root: root.current!, fly: part("fly"), near: part("near"), far: part("far"), sit: part("sit") };
  }, []);
  return (
    <div ref={root} aria-hidden className={cn("pointer-events-none absolute size-0 opacity-0", className)}>
      <svg width="1" height="1" className="absolute left-0 top-0 overflow-visible fill-crow stroke-crow-rim">
        <g transform={`scale(${scale})`} strokeWidth={0.9 / scale} strokeLinejoin="round">
          <g data-part="fly">
            <g transform="translate(0,-24)">
              <g transform="translate(10,-4)" opacity="0.5">
                <g data-part="far">
                  <path d={WING} transform="translate(-2,4) scale(0.92)" />
                </g>
              </g>
              <path d={BODY} />
              <g transform="translate(4,-4)">
                <g data-part="near">
                  <path d={WING} transform="translate(-4,4)" />
                </g>
              </g>
            </g>
          </g>
          <g data-part="sit" opacity="0">
            <path d={SITTING} />
            <path d="M4,-33 C10,-22 4,-10 -14,-2" fill="none" strokeWidth="1.6" opacity="0.4" />
            <path d="M2,-3 V0 H6 M-3,-3 V0 H1" fill="none" strokeWidth="1.8" />
          </g>
        </g>
      </svg>
    </div>
  );
}
