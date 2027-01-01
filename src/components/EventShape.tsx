import type { ReactNode, Ref } from "react";
import type { Shape } from "@/lib/eventScene";
import { cn } from "@/lib/utils";

const round = (n: number, d: string) => Array.from({ length: n }, (_, i) => <path key={i} transform={`rotate(${(i * 360) / n} 12 12)`} d={d} />);
const drawn = (children: ReactNode, width = 1.5) => (
  <g stroke="currentColor" strokeWidth={width} strokeLinecap="round" fill="none">
    {children}
  </g>
);
const filled = (d: string) => <path fill="currentColor" d={d} />;

/** Every festive shape in one 24 by 24 box, in whatever colour its text is. */
const SHAPES: Record<Shape, ReactNode> = {
  flake: drawn(round(6, "M12 12V2.5M12 6l-2.4-2M12 6l2.4-2")),
  dot: <circle cx="12" cy="12" r="7" fill="currentColor" />,
  spark: filled("M12 2c.9 6.1 2.9 8.9 10 10-7.1 1.1-9.1 3.9-10 10-.9-6.1-2.9-8.9-10-10 7.1-1.1 9.1-3.9 10-10Z"),
  burst: drawn(round(10, "M12 8V2.5"), 1.7),
  petal: filled("M12 2c4.5 4 6 8 5 12.5-.8 3.8-2.8 6.3-5 7.5-2.2-1.2-4.2-3.7-5-7.5C6 10 7.5 6 12 2Zm0 2.8L11 2.6h2l-1 2.2Z"),
  leaf: (
    <>
      {filled("M20 3C9 3 3.5 8.5 4.5 18.5 14.5 19.5 20 14 20 3Z")}
      <path d="M3 21 13 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </>
  ),
  clover: (
    <>
      <g fill="currentColor">{round(4, "M12 11.5C7.5 9.5 7 6.8 8.3 5.3 9.6 4 11.3 4.5 12 6c.7-1.5 2.4-2 3.7-.7 1.3 1.5.8 4.2-3.7 6.2Z")}</g>
      <path d="M12 12c.5 4 1.5 7 3.5 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </>
  ),
  lantern: filled("M9 3h6v2c3 .8 4.5 3.4 4.5 6.5S18 17.2 15 18v2h-2v3h-2v-3H9v-2c-3-.8-4.5-3.4-4.5-6.5S6 5.8 9 5V3Z"),
  flame: filled("M12 1.5c.6 4 5.5 6.8 5.5 12.3A5.6 5.6 0 0 1 12 19.5a5.6 5.6 0 0 1-5.5-5.7C6.5 8.3 11.4 5.5 12 1.5ZM6 21h12v1.5H6V21Z"),
  star: filled("m12 2 2.9 6.6 7.1.7-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7L12 2Z"),
  wish: filled("M11.5 0h1v4H16v19H8V4h3.5V0Z"),
  moon: filled("M15.5 2.5A9.8 9.8 0 1 0 21.5 16 8.3 8.3 0 0 1 15.5 2.5Z"),
  bat: filled("M12 8.2c.5-.9.7-1.6.8-2.4l1.3 1.4c.9.7 1.9 1.3 2.7 2.6 2-1.7 4.3-2.1 7.2-1.5-1.6.9-2.8 2.6-3 5.4-1.7-1-3.3-.5-4.3 1.5-1.4-.8-2.7-.3-3.7 1.6h-2c-1-1.9-2.3-2.4-3.7-1.6-1-2-2.6-2.5-4.3-1.5-.2-2.8-1.4-4.5-3-5.4 2.9-.6 5.2-.2 7.2 1.5.8-1.3 1.8-1.9 2.7-2.6l1.3-1.4c.1.8.3 1.5.8 2.4Z"),
  confetti: <rect x="8.5" y="3" width="7" height="18" rx="2" fill="currentColor" />,
  balloon: (
    <>
      {filled("M12 1c4.4 0 7.2 3.2 7.2 7.3 0 4.3-3.6 8-7.2 8.7-3.6-.7-7.2-4.4-7.2-8.7C4.8 4.2 7.6 1 12 1Z")}
      <path d="M12 17c-1.5 2.5 1.5 4 0 6.5" stroke="currentColor" strokeWidth="1.2" fill="none" />
    </>
  ),
  heart: filled("M12 21C5 15.5 2 12 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 4-3 7.5-10 13Z"),
  flower: <g fill="currentColor">{round(5, "M12 11C8.5 9 8.5 3 12 2c3.5 1 3.5 7 0 9Z")}</g>,
  feather: filled("M20 2C10 3 5 8 5 16l-2 5 1.5.7L7 17c8 .5 12.5-5 13-15Z"),
  sun: (
    <>
      <circle cx="12" cy="12" r="5" fill="currentColor" />
      {drawn(round(8, "M12 4V1.5"), 2)}
    </>
  ),
  fish: filled("M2 12c3-5 9-7 14-3l6-4c-1.5 4.5-1.5 9.5 0 14l-6-4c-5 4-11 2-14-3Z"),
  note: filled("M9 3l11-2v15.5a3.5 3.5 0 1 1-2-3.2V6.5l-7 1.3v11.7a3.5 3.5 0 1 1-2-3.2V3Z"),
  paw: (
    <g fill="currentColor">
      <path d="M12 11c3.5 0 6.5 3.5 6.5 6.5S16 21 12 21s-6.5-.5-6.5-3.5S8.5 11 12 11Z" />
      <circle cx="4.5" cy="10.5" r="2.3" />
      <circle cx="9" cy="5.5" r="2.5" />
      <circle cx="15" cy="5.5" r="2.5" />
      <circle cx="19.5" cy="10.5" r="2.3" />
    </g>
  ),
};

export default function EventShape({ ref, shape, size, className, style }: { ref?: Ref<SVGSVGElement>; shape: Shape; size: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg ref={ref} aria-hidden viewBox="0 0 24 24" width={size} height={size} className={cn("overflow-visible", className)} style={style}>
      {SHAPES[shape]}
    </svg>
  );
}
