import { beforeEach, describe, expect, it, vi } from "vitest";

/** The walk over a title's relations, with AniList's answers stubbed. */

const gql = vi.hoisted(() => vi.fn());
vi.mock("./anilist", () => ({ gql, TTL: { day: 86_400 } }));

import { loadFranchise } from "./franchise";

const media = (id: number) => ({ id, type: "ANIME", title: { romaji: `T${id}`, english: null, native: null }, isAdult: false, genres: [] });
const answer = (id: number, edges: [string, number][]) => ({
  Page: { media: [{ ...media(id), relations: { edges: edges.map(([relationType, to]) => ({ relationType, node: media(to) })) } }] },
});

describe("the franchise walk", () => {
  beforeEach(() => gql.mockReset());

  it("shows a title from the same universe without walking on from it", async () => {
    gql.mockResolvedValueOnce(answer(1, [["SAME_UNIVERSE", 2]]));
    const graph = await loadFranchise(1);
    expect(graph.edges).toEqual([{ from: 1, to: 2, relation: "SAME_UNIVERSE" }]);
    expect(gql).toHaveBeenCalledTimes(1);
  });

  it("walks on through a sequel", async () => {
    gql.mockResolvedValueOnce(answer(1, [["SEQUEL", 2]])).mockResolvedValueOnce(answer(2, []));
    await loadFranchise(1);
    expect(gql).toHaveBeenCalledTimes(2);
  });

  it("asks for the relations by their current names, which AniList only gives to a request naming the version", async () => {
    gql.mockResolvedValueOnce(answer(1, []));
    await loadFranchise(1);
    expect(gql.mock.lastCall?.[0]).toContain("relationType(version: 3)");
  });
});
