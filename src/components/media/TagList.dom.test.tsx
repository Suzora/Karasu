import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import type { MediaTag } from "@/api/queries";
import { TagList } from "./TagList";

const phone = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/usePhoneShell", () => ({ usePhoneShell: () => phone.on }));

const tag = (over: Partial<MediaTag>): MediaTag => ({
  name: "Travel",
  description: "Moving between places.",
  rank: 90,
  isMediaSpoiler: false,
  isGeneralSpoiler: false,
  ...over,
});

/** A title's tags: each leads to the search, and says what it means. */
describe("TagList", () => {
  afterEach(() => {
    phone.on = false;
  });

  it("links a tag to the search of the title's own medium, with its meaning", () => {
    renderWithProviders(<TagList tags={[tag({})]} type="MANGA" />);
    const link = screen.getByRole("link", { name: /Travel/ });
    expect(link.getAttribute("href")).toMatch(/^\/search\?.*tag=Travel/);
    expect(link.getAttribute("href")).toContain("scope=MANGA");
    expect(link).toHaveAttribute("aria-description", "Moving between places.");
  });

  it("explains a tag on the phone before it searches", async () => {
    phone.on = true;
    renderWithProviders(<TagList tags={[tag({})]} type="ANIME" />);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /Travel/ }));
    expect(await screen.findByText("Moving between places.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "detail.tagSearch" })).toBeInTheDocument();
  });

  it("links a tag AniList does not explain straight away, on the phone too", () => {
    phone.on = true;
    renderWithProviders(<TagList tags={[tag({ description: null })]} type="ANIME" />);
    expect(screen.getByRole("link", { name: /Travel/ })).toBeInTheDocument();
  });

  it("keeps a tag that gives something away behind its button", async () => {
    renderWithProviders(<TagList tags={[tag({}), tag({ name: "Time Skip", isGeneralSpoiler: true })]} type="ANIME" />);
    expect(screen.queryByText("Time Skip")).toBeNull();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /showSpoilerTags/ }));
    expect(screen.getByRole("link", { name: /Time Skip/ })).toBeInTheDocument();
  });
});
