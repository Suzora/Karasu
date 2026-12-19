import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import type { FranchiseGraph } from "@/api/franchise";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders, signIn, signOut } from "@/test/render";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const graph: FranchiseGraph = {
  rootId: 900,
  nodes: [
    {
      id: 900,
      type: "ANIME",
      title: { romaji: "Root", english: null, native: null },
      coverImage: { large: null },
      isAdult: null,
      format: "TV",
      listStatus: "COMPLETED",
      progress: 12,
      total: 12,
      startDate: { year: 2019, month: 1, day: 1 },
    },
    {
      id: 901,
      type: "ANIME",
      title: { romaji: "Sequel", english: null, native: null },
      coverImage: { large: null },
      isAdult: null,
      format: "TV",
      listStatus: null,
      progress: null,
      total: 12,
      startDate: { year: 2021, month: 1, day: 1 },
    },
  ],
  edges: [{ from: 900, to: 901, relation: "SEQUEL" }],
  truncated: false,
};

vi.mock("@/api/franchise", async (orig) => ({
  ...(await orig<typeof import("@/api/franchise")>()),
  loadFranchise: () => Promise.resolve(graph),
}));

import Franchise from "./Franchise";

const store = new Map<string, string>();

/** jsdom implements no pointer capture, and the canvas's release handler asks about it on every pointerup. */
Object.assign(HTMLElement.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => {},
  releasePointerCapture: () => {},
});

function mount() {
  return renderWithProviders(
    <Routes>
      <Route path="/franchise/:id" element={<Franchise />} />
    </Routes>,
    { route: "/franchise/900" },
  );
}

beforeEach(() => {
  store.clear();
  // The dom project shares one jsdom per file; a Map keeps each test's remembered choice its own.
  vi.spyOn(Storage.prototype, "getItem").mockImplementation((k) => store.get(k) ?? null);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation((k, v) => void store.set(k, v));
  useContentFilter.setState({ level: "off", ready: true, error: null });
  signIn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  signOut();
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

/** The colour key itself, or null while it is folded; the release order beside the map is made of lists too. */
const legendList = () => document.getElementById(screen.getByRole("button", { name: "franchise.legend" }).getAttribute("aria-controls") ?? "");

describe("Franchise legend", () => {
  /** The header used to carry the key in one row that could not wrap, and on a phone it pushed the page sideways. */
  it("keeps the key out of the header and starts it folded", async () => {
    mount();
    const toggle = await screen.findByRole("button", { name: "franchise.legend" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(screen.getByRole("banner")).queryByText("franchise.notOnList")).toBeNull();
    expect(legendList()).toBeNull();
  });

  it("opens to every status the palette colours, plus the untracked ring, and remembers that", async () => {
    const user = userEvent.setup({ delay: null });
    mount();
    await user.click(await screen.findByRole("button", { name: "franchise.legend" }));
    const items = within(legendList()!).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "status.ANIME.CURRENT",
      "status.ANIME.REPEATING",
      "status.ANIME.COMPLETED",
      "status.ANIME.PAUSED",
      "status.ANIME.DROPPED",
      "status.ANIME.PLANNING",
      "franchise.notOnList",
    ]);
    cleanup();

    mount();
    expect(await screen.findByRole("button", { name: "franchise.legend" })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "franchise.legend" }));
    expect(legendList()).toBeNull();
    expect(store.get("karasu-franchise-legend")).toBe("closed");
  });

  /** An adult relative shown at all is shown veiled while the blur is on, as it is on every other cover. */
  it("veils an adult relative's cover while the blur is on", async () => {
    graph.nodes[1] = { ...graph.nodes[1], isAdult: true, coverImage: { large: "https://example.test/adult.jpg" } };
    useContentFilter.setState({ level: "off", blurAdult: true, ready: true, error: null });
    const { baseElement } = mount();
    await screen.findAllByText("Sequel");
    const covers = baseElement.querySelectorAll('img[src="https://example.test/adult.jpg"]');
    expect(covers.length).toBeGreaterThan(0);
    for (const img of covers) expect(img).toHaveClass("veil");
    graph.nodes[1] = { ...graph.nodes[1], isAdult: null, coverImage: { large: null } };
  });
});

describe("The release order beside the map", () => {
  it("lists the series in order, says where to go on, and unfolds the chosen title's actions", async () => {
    const user = userEvent.setup();
    mount();
    const order = await screen.findByRole("complementary", { name: "franchise.order" });
    const rows = within(order).getAllByRole("button", { name: /^(Root|Sequel)/ });
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("Root"), expect.stringContaining("Sequel")]);
    expect(rows[1]).toHaveTextContent("franchise.continueHere");
    // The title the reader came from is the chosen one, so its page is one press away.
    expect(rows[0]).toHaveAttribute("aria-expanded", "true");
    expect(within(order).getAllByRole("button", { name: "franchise.openDetail" })).toHaveLength(1);
    await user.click(rows[1]);
    expect(rows[0]).toHaveAttribute("aria-expanded", "false");
    expect(rows[1]).toHaveAttribute("aria-expanded", "true");
    expect(within(order).getAllByRole("button", { name: "franchise.openDetail" })).toHaveLength(1);
  });
});
