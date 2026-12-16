import type { CSSProperties, Ref } from "react";
import { cn } from "@/lib/utils";

/** One feather, 24 by 70 at full size, in whatever colour its text is. */
export default function Feather({ ref, scale, className, style }: { ref?: Ref<SVGSVGElement>; scale: number; className?: string; style?: CSSProperties }) {
  return (
    <svg ref={ref} aria-hidden viewBox="0 0 24 70" width={24 * scale} height={70 * scale} className={cn("overflow-visible", className)} style={style}>
      <path
        fill="currentColor"
        d="M13,1 C21,10 22,28 17,42 L14.5,47 L15.5,41 L12.6,51 L12,69 L11,69 L11,51 L7,45 L9,44 L5,37 C1,24 5,9 13,1 Z"
      />
      <path d="M13,4 C11.5,20 11.5,36 11.6,52" className="stroke-surface-950" fill="none" strokeWidth="1" opacity="0.45" />
    </svg>
  );
}
