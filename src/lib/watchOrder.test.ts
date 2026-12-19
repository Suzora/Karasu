import { describe, expect, it } from "vitest";
import type { FranchiseEdge, FranchiseNode } from "@/api/franchise";
import { startKey, watchOrder, withOwnList } from "@/lib/watchOrder";
import { entry, listResult, media } from "@/test/fixtures";

const node = (id: number, year: number | null, over: Partial<FranchiseNode> = {}): FranchiseNode => ({
  id,
  type: "ANIME",
  title: { romaji: `T${id}`, english: null, native: null },
  coverImage: { large: null },
  format: "TV",
  isAdult: false,
  listStatus: null,
  progress: null,
  total: 12,
  startDate: year === null ? null : { year, month: 4, day: 1 },
  ...over,
});
const edge = (from: number, to: number, relation: string): FranchiseEdge => ({ from, to, relation });
const NOW = new Date("2026-12-19T12:00:00Z");
const ids = (nodes: FranchiseNode[]) => nodes.map((n) => n.id);

describe("watchOrder", () => {
  it("puts the sequel chain in the order it came out and everything else apart from it", () => {
    const nodes = [node(3, 2024), node(1, 2020), node(2, 2022), node(9, 2021, { format: "OVA" }), node(8, 2015, { type: "MANGA" })];
    const edges = [edge(3, 2, "PREQUEL"), edge(2, 1, "PREQUEL"), edge(2, 9, "SIDE_STORY"), edge(1, 8, "SOURCE")];
    const order = watchOrder(nodes, edges, 3, NOW);
    expect(ids(order.main)).toEqual([1, 2, 3]);
    expect(ids(order.side)).toEqual([8, 9]);
  });

  it("finds the series a side story belongs to, when that is where the reader came from", () => {
    const nodes = [node(9, 2021), node(1, 2020), node(2, 2022)];
    const order = watchOrder(nodes, [edge(9, 1, "PARENT"), edge(1, 2, "SEQUEL")], 9, NOW);
    expect(ids(order.main)).toEqual([1, 2]);
    expect(ids(order.side)).toEqual([9]);
  });

  it("keeps the reader's own chain over a longer spin-off's", () => {
    const nodes = [node(1, 2020), node(2, 2021), node(5, 2010), node(6, 2011), node(7, 2012)];
    const edges = [edge(1, 2, "SEQUEL"), edge(1, 5, "SPIN_OFF"), edge(5, 6, "SEQUEL"), edge(6, 7, "SEQUEL")];
    expect(ids(watchOrder(nodes, edges, 1, NOW).main)).toEqual([1, 2]);
  });

  it("keeps a manga's chain to manga", () => {
    const nodes = [node(1, 2020, { type: "MANGA" }), node(2, 2021, { type: "MANGA" }), node(3, 2022)];
    const order = watchOrder(nodes, [edge(1, 2, "SEQUEL"), edge(1, 3, "ADAPTATION")], 1, NOW);
    expect(ids(order.main)).toEqual([1, 2]);
  });

  it("puts a title without a date last, and one known by its year after that year's dated ones", () => {
    const year = node(2, 2022, { startDate: { year: 2022, month: null, day: null } });
    const nodes = [node(4, null), year, node(3, 2022), node(1, 2023)];
    const edges = [edge(4, 2, "PREQUEL"), edge(2, 3, "PREQUEL"), edge(3, 1, "SEQUEL")];
    expect(ids(watchOrder(nodes, edges, 4, NOW).main)).toEqual([3, 2, 1, 4]);
  });

  describe("where to go on", () => {
    const chain = [edge(1, 2, "SEQUEL"), edge(2, 3, "SEQUEL")];
    const at = (...list: FranchiseNode[]) => watchOrder(list, chain, 1, NOW).here;
    it("is the title being watched, wherever it stands", () => {
      expect(at(node(1, 2020), node(2, 2021, { listStatus: "CURRENT" }), node(3, 2022))).toBe(2);
    });
    it("is else the first one neither finished nor dropped", () => {
      expect(at(node(1, 2020, { listStatus: "COMPLETED" }), node(2, 2021, { listStatus: "DROPPED" }), node(3, 2022))).toBe(3);
    });
    it("is never one that is not out yet", () => {
      expect(at(node(1, 2020, { listStatus: "COMPLETED" }), node(2, 2027), node(3, null))).toBeNull();
    });
  });
});

describe("startKey", () => {
  it("reads nothing out of a missing year", () => {
    expect(startKey({ year: null, month: 4, day: 1 })).toBe(Infinity);
    expect(startKey(null)).toBe(Infinity);
  });
});

describe("withOwnList", () => {
  it("takes the state from the list the app holds, over the one the graph was fetched with", () => {
    const stale = node(1, 2020, { listStatus: "CURRENT", progress: 3 });
    const gone = node(2, 2021, { listStatus: "PLANNING", progress: 0 });
    const list = listResult([entry({ media: media({ id: 1 }), status: "COMPLETED", progress: 12 })]);
    const [a, b] = withOwnList([stale, gone], { ANIME: list });
    expect(a).toMatchObject({ listStatus: "COMPLETED", progress: 12 });
    expect(b).toMatchObject({ listStatus: null, progress: null });
  });
  it("leaves a medium whose list is not loaded as AniList answered it", () => {
    const n = node(1, 2020, { listStatus: "CURRENT", progress: 3 });
    expect(withOwnList([n], {})[0]).toBe(n);
  });
});
