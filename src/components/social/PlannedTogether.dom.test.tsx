import { describe, expect, it, vi, afterEach } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PlannedTogether } from "@/components/social/PlannedTogether";
import { entry, media } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";

const planned = (id: number, status = "FINISHED") =>
  entry({ id, status: "PLANNING", media: media({ id, status, title: { romaji: `Show ${id}`, english: null, native: null } }) });

afterEach(() => vi.restoreAllMocks());

describe("PlannedTogether", () => {
  it("suggests one title, names the others, and never suggests the same one twice running", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const user = userEvent.setup();
    renderWithProviders(<PlannedTogether name="Mikan" entries={[planned(1), planned(2), planned(3)]} />);
    expect(screen.getByRole("heading")).toHaveTextContent("Show 1");
    expect(screen.getByRole("link", { name: "Show 2" })).toHaveAttribute("href", "/media/2");
    expect(screen.queryByRole("link", { name: "Show 1" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "social.togetherAnother" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Show 2");
    await user.click(screen.getByRole("button", { name: "social.togetherAnother" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Show 1");
  });

  it("suggests nothing that is not out yet, though it still names it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    renderWithProviders(<PlannedTogether name="Mikan" entries={[planned(1, "NOT_YET_RELEASED"), planned(2)]} />);
    expect(screen.getByRole("heading")).toHaveTextContent("Show 2");
    expect(screen.getByRole("link", { name: "Show 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "social.togetherAnother" })).toBeNull();
  });

  it("draws nothing when there is nothing to start", () => {
    const { container } = renderWithProviders(<PlannedTogether name="Mikan" entries={[planned(1, "NOT_YET_RELEASED")]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
