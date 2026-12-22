import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { media } from "@/test/fixtures";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders } from "@/test/render";

vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  searchMedia: async () => ({
    pageInfo: { hasNextPage: false },
    media: [
      media({ id: 1, isAdult: true, title: { romaji: "Explicit", english: null, native: null } }),
      media({ id: 2, title: { romaji: "Plain", english: null, native: null } }),
    ],
  }),
}));

import MatchPicker from "./MatchPicker";

afterEach(() => {
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("the match picker's covers", () => {
  it("blur an explicit title while that setting is on, and no other", async () => {
    useContentFilter.setState({ level: "off", blurAdult: true, ready: true, error: null });
    renderWithProviders(<MatchPicker parsedTitle="Some title" season={1} onPick={() => {}} onCancel={() => {}} />);
    const cover = async (name: string) => (await screen.findByRole("button", { name: new RegExp(name) })).querySelector("img");
    expect(await cover("Explicit")).toHaveClass("veil-thumb");
    expect(await cover("Plain")).not.toHaveClass("veil-thumb");
  });
});
