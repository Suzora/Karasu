import { useRef } from "react";
import { Link } from "react-router";
import { area, curveMonotoneX, line } from "d3-shape";
import { scaleLinear, scalePoint } from "d3-scale";
import { labelWidth } from "@/lib/charts";
import { seriesDelay } from "@/lib/motion";
import { useElementWidth } from "@/hooks/useElementWidth";

/** The width laid out until the drawn one is measured. */
const FALLBACK_WIDTH = 620;

/** A smoothed area over years; `curveMonotoneX` never overshoots, and `pathLength={1}` keeps the draw-on pure markup. */
export function AreaChart({
  data,
  height = 150,
  domain,
  format = String,
  linkOf,
}: {
  data: { label: string; value: number }[];
  height?: number;
  /** A range that does not start at zero; it draws the line alone, since a filled area would overstate the change. */
  domain?: [number, number];
  /** How a value is written beside its point; the hover title keeps the exact one. */
  format?: (value: number) => string;
  /** The titles behind a point; its whole column then is the link, as the point alone is too small to hit. */
  linkOf?: (label: string) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The drawn width as the viewBox, so a label is set at its type step rather than scaled under it.
  const W = useElementWidth(box) || FALLBACK_WIDTH;
  if (data.length < 2) return null;

  const widest = Math.max(...data.map((d) => Math.max(labelWidth(d.label), labelWidth(format(d.value)))));
  // Half a label stands past the first and the last point, and the drawing clips whatever leaves it.
  const padX = Math.max(14, Math.ceil(widest / 2) + 1);
  const top = 16;
  const bottom = 20;
  const floor = height - bottom;

  const x = scalePoint<string>()
    .domain(data.map((d) => d.label))
    .range([padX, W - padX]);
  const y = scaleLinear()
    .domain(domain ?? [0, Math.max(...data.map((d) => d.value), 1)])
    .range([floor, top]);

  const pts = data.map((d) => ({ x: x(d.label) ?? 0, y: y(d.value) }));
  // Drawn at their real size the labels can collide, so every nth point is labelled, counted back from the newest.
  const every = Math.max(1, Math.ceil((widest + 6) / ((W - 2 * padX) / (data.length - 1))));
  const labelled = (i: number) => (data.length - 1 - i) % every === 0;
  const areaPath = area<{ x: number; y: number }>()
    .x((p) => p.x)
    .y0(floor)
    .y1((p) => p.y)
    .curve(curveMonotoneX)(pts);
  const linePath = line<{ x: number; y: number }>()
    .x((p) => p.x)
    .y((p) => p.y)
    .curve(curveMonotoneX)(pts);

  return (
    <div ref={box} className="w-full">
      <svg data-chart viewBox={`0 0 ${W} ${height}`} className="block w-full">
        {!domain && <path d={areaPath ?? ""} fill="rgba(var(--accent-rgb), .14)" className="animate-fade-in" />}
        <path
          d={linePath ?? ""}
          fill="none"
          stroke="var(--color-accent-500)"
          strokeWidth={1.5}
          strokeLinejoin="round"
          pathLength={1}
          style={{
            strokeDasharray: 1,
            ["--draw-length" as string]: 1,
            animation: "drawLine 900ms var(--ease-out-expo) forwards",
          }}
        />
        {pts.map((p, i) => (
          <g
            key={data[i].label}
            className="chart-in"
            style={{ animationDelay: `${seriesDelay(i, pts.length)}ms` }}
          >
            <title>{`${data[i].label}: ${data[i].value}`}</title>
            <circle cx={p.x} cy={p.y} r={2.5} fill="var(--color-accent-400)" />
            {labelled(i) && (
              <>
                <text
                  x={p.x}
                  y={p.y - 7}
                  textAnchor="middle"
                  className="fill-ink-300 text-2xs font-medium tabular-nums"
                >
                  {format(data[i].value)}
                </text>
                <text
                  x={p.x}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-ink-600 text-2xs tabular-nums"
                >
                  {data[i].label}
                </text>
              </>
            )}
          </g>
        ))}
        {linkOf &&
          data.map((d, i) => {
            const half = (W - 2 * padX) / (data.length - 1) / 2;
            return (
              <Link key={d.label} to={linkOf(d.label)} aria-label={`${d.label}: ${d.value}`}>
                <rect x={pts[i].x - half} y={0} width={2 * half} height={height} rx={6} className="fill-transparent transition-surface hover:fill-ink-100/5">
                  <title>{`${d.label}: ${d.value}`}</title>
                </rect>
              </Link>
            );
          })}
      </svg>
    </div>
  );
}
