import { describe, expect, it } from "vitest";
import type { ExternalLink } from "@/api/queries";
import { groupLinks } from "./externalLinks";

const link = (id: number, type: string | null, over: Partial<ExternalLink> = {}): ExternalLink => ({
  id, site: `Site ${id}`, url: `https://example.org/${id}`, type, color: null, language: null, notes: null, isDisabled: false, ...over,
});

/** AniList sends one flat list; the page shows where to watch first, then the official pages, then the social ones. */
describe("groupLinks", () => {
  it("sorts by kind and keeps AniList's order inside each", () => {
    const groups = groupLinks([link(1, "SOCIAL"), link(2, "STREAMING"), link(3, "INFO"), link(4, "STREAMING")]);
    expect(groups.map((g) => [g.kind, g.links.map((l) => l.id)])).toEqual([["streaming", [2, 4]], ["info", [3]], ["social", [1]]]);
  });

  it("leaves out a link AniList switched off, and a group nothing is left in", () => {
    expect(groupLinks([link(1, "STREAMING", { isDisabled: true }), link(2, "INFO")]).map((g) => g.kind)).toEqual(["info"]);
    expect(groupLinks([])).toEqual([]);
  });

  it("files a kind it does not know with the official pages rather than dropping it", () => {
    expect(groupLinks([link(1, null), link(2, "PODCAST")])).toMatchObject([{ kind: "info", links: [{ id: 1 }, { id: 2 }] }]);
  });
});
