import { describe, expect, it } from "vitest";
import { AreaChart } from "./AreaChart";
import { labelWidth } from "@/lib/charts";
import { html, texts } from "@/test/markup";

/** Static markup needs no DOM, so the filename stays without `.dom`; the tests ask only what the output holds. */

describe("AreaChart", () => {
  const data = [
    { label: "2021", value: 42 },
    { label: "2022", value: 17 },
    { label: "2023", value: 88 },
  ];

  it("writes every point's value and label, like the line it succeeds", () => {
    const out = texts(html(<AreaChart data={data} />));
    for (const d of data) {
      expect(out).toContain(String(d.value));
      expect(out).toContain(d.label);
    }
  });

  it("draws a curve, not a polyline, and keeps the theme's palette", () => {
    const markup = html(<AreaChart data={data} />);
    // curveMonotoneX emits cubic segments — a C in the path is the curve.
    expect(markup).toMatch(/<path[^>]*d="[^"]*C/);
    expect(markup).toContain("var(--color-accent-500)");
    expect(markup).toContain("rgba(var(--accent-rgb)");
    expect(markup).not.toMatch(/(?:fill|stroke)="#/);
  });

  it("normalizes the draw-on with pathLength, since a curve's length is not knowable in markup", () => {
    expect(html(<AreaChart data={data} />)).toContain('pathLength="1"');
  });

  /** Labels are drawn at their type step, so a crowded axis labels every nth point and keeps the newest. */
  it("thins the labels where they would collide, and names every point on hover", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ label: String(1990 + i), value: i + 10 }));
    const markup = html(<AreaChart data={many} />);
    const out = texts(markup);
    expect(out).toContain("2029");
    expect(out).not.toContain("2028");
    expect(out.filter((t) => /^\d{4}$/.test(t))).toHaveLength(20);
    expect(markup.match(/<title>/g) ?? []).toHaveLength(40);
  });

  it("declines a single point — one dot is not a series", () => {
    expect(html(<AreaChart data={[{ label: "2024", value: 3 }]} />)).toBe("");
  });

  it("draws a range that does not start at zero as a line alone, since a filled area would overstate it", () => {
    const markup = html(<AreaChart data={data} domain={[10, 90]} />);
    expect(markup).not.toContain("rgba(var(--accent-rgb)");
    expect(markup).toContain("var(--color-accent-500)");
  });

  /** The drawing clips at its edges, so a date cut there reads as another day. */
  it.each(["28. Nov.", "11月28日", "2021"])("keeps the first and the last label inside the drawing: %s", (label) => {
    const days = [label, "b", "c", `${label} `].map((l, i) => ({ label: l, value: i + 1 }));
    const markup = html(<AreaChart data={days} />);
    const width = Number(markup.match(/viewBox="0 0 (\d+)/)![1]);
    const xs = [...markup.matchAll(/<text x="([\d.]+)"/g)].map((m) => Number(m[1]));
    const half = labelWidth(label) / 2;
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(half);
    expect(Math.max(...xs)).toBeLessThanOrEqual(width - half);
  });
});
