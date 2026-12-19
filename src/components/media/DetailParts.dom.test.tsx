import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { DetailLinks } from "./DetailLinks";

describe("the links", () => {
  const link = (id: number, site: string, type: string) => ({ id, site, url: "https://example.org", type, color: null, language: null, notes: null, isDisabled: false });

  it("names each group, and calls a manga's sites places to read", () => {
    const links = [link(1, "Streamer", "STREAMING"), link(2, "Official Site", "INFO"), link(3, "Social", "SOCIAL")];
    const { unmount } = renderWithProviders(<DetailLinks links={links} manga={false} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["detail.linksStreaming", "detail.linksInfo", "detail.linksSocial"]);
    unmount();
    renderWithProviders(<DetailLinks links={links} manga />);
    expect(screen.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("detail.linksReading");
  });

  it("draws nothing without a link", () => {
    renderWithProviders(<DetailLinks links={[]} manga={false} />);
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
