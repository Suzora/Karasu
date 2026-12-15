import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { useLocation } from "react-router";
import { renderWithProviders } from "@/test/render";
import { DetailTabs } from "./DetailTabs";

const Where = () => <output>{useLocation().search}</output>;
const draw = (route: string) =>
  renderWithProviders(
    <>
      <DetailTabs tabs={["episodes", "reviews", "cast", "trend"]} render={(tab) => <p>body {tab}</p>} />
      <Where />
    </>,
    { route },
  );

/** Each part spends its own request when it mounts, so only the chosen one may be on the page. */
describe("DetailTabs", () => {
  it("opens on the first part and draws no other", () => {
    draw("/media/1");
    expect(screen.getByRole("radio", { name: "detail.episodes" })).toBeChecked();
    expect(screen.getAllByText(/^body /)).toHaveLength(1);
    expect(screen.getByText("body episodes")).toBeInTheDocument();
  });

  it("swaps the part and keeps the choice in the URL, so Back returns to it", async () => {
    draw("/media/1");
    fireEvent.click(screen.getByRole("radio", { name: "detail.tabCast" }));
    expect(screen.getByText("body cast")).toBeInTheDocument();
    expect(screen.queryByText("body episodes")).not.toBeInTheDocument();
    expect(await screen.findByText("?tab=cast")).toBeInTheDocument();
  });

  it("opens the part the URL names", () => {
    draw("/media/1?tab=reviews");
    expect(screen.getByText("body reviews")).toBeInTheDocument();
  });

  it("falls back to the first part for a name it does not know", () => {
    draw("/media/1?tab=nope");
    expect(screen.getByText("body episodes")).toBeInTheDocument();
  });
});
