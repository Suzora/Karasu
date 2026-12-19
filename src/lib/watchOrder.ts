import type { FranchiseEdge, FranchiseNode } from "@/api/franchise";
import type { FuzzyDate, ListResult, MediaType } from "@/api/types";

/** A franchise as a list: its main story by release, everything else by release, and where the viewer goes on. */
export interface WatchOrder {
  main: FranchiseNode[];
  side: FranchiseNode[];
  /** The main story's title to go on with; null when everything out is done. */
  here: number | null;
}

/** A start date as one sortable number; a part nobody knows sorts after the known ones, and no year after everything. */
export function startKey(date: FuzzyDate | null | undefined): number {
  if (!date?.year) return Infinity;
  return date.year * 10_000 + (date.month ?? 99) * 100 + (date.day ?? 99);
}

/** The titles joined to this one by sequels and prequels alone, within its own medium. */
function chainOf(root: FranchiseNode, byId: Map<number, FranchiseNode>, edges: FranchiseEdge[]): Set<number> {
  const chain = new Set([root.id]);
  const queue = [root.id];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const e of edges) {
      if (e.relation !== "SEQUEL" && e.relation !== "PREQUEL") continue;
      const other = e.from === id ? e.to : e.to === id ? e.from : null;
      if (other === null || chain.has(other) || byId.get(other)?.type !== root.type) continue;
      chain.add(other);
      queue.push(other);
    }
  }
  return chain;
}

/** AniList names no watching order, so this is the order of release; the main story is the longest chain of sequels. */
export function watchOrder(nodes: FranchiseNode[], edges: FranchiseEdge[], rootId: number, now = new Date()): WatchOrder {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = byId.get(rootId);
  let chain = root ? chainOf(root, byId, edges) : new Set<number>();
  // A title with no sequel of its own is a side story of something, so the longest chain around it is the main one.
  if (root && chain.size === 1) {
    for (const n of nodes) {
      if (n.type !== root.type) continue;
      const other = chainOf(n, byId, edges);
      if (other.size > chain.size) chain = other;
    }
  }
  const sorted = [...nodes].sort((a, b) => startKey(a.startDate) - startKey(b.startDate) || a.id - b.id);
  const main = sorted.filter((n) => chain.has(n.id));
  const today = now.getFullYear() * 10_000 + (now.getMonth() + 1) * 100 + now.getDate();
  // A year alone counts as out once that year has begun, since AniList would name the day of one still to come.
  const out = (n: FranchiseNode) => startKey({ year: null, month: 1, day: 1, ...dateFloor(n.startDate) }) <= today;
  const here =
    main.find((n) => n.listStatus === "CURRENT" || n.listStatus === "REPEATING") ??
    main.find((n) => n.listStatus !== "COMPLETED" && n.listStatus !== "DROPPED" && out(n));
  return { main, side: sorted.filter((n) => !chain.has(n.id)), here: here?.id ?? null };
}

/** The earliest day a partly known date can mean. */
const dateFloor = (d: FuzzyDate | null) => (d ? { year: d.year, month: d.month ?? 1, day: d.day ?? 1 } : {});

/** The graph's nodes with the state of the list the app holds, which an edit moves at once and a cached graph does not. */
export function withOwnList(nodes: FranchiseNode[], lists: Partial<Record<MediaType, ListResult>>): FranchiseNode[] {
  const own = new Map(
    Object.entries(lists).map(([type, list]) => [type, new Map(list.lists.flatMap((g) => g.entries.map((e) => [e.mediaId, e] as const)))]),
  );
  return nodes.map((n) => {
    const entries = own.get(n.type);
    if (!entries) return n;
    const entry = entries.get(n.id);
    return { ...n, listStatus: entry?.status ?? null, progress: entry?.progress ?? null };
  });
}
