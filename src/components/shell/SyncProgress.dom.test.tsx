import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { SyncStatus } from "@/api/types";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const status = vi.fn<() => Promise<SyncStatus>>();

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  syncStatus: () => status(),
}));

import { SyncProgressBar, SyncProgressRow } from "./SyncProgress";

const base: SyncStatus = {
  connected: true,
  draining: false,
  queued: [],
  recent: [{ seq: 4, source: "list", operation: "Page", startedAgoMs: 0, durationMs: 300, pacedMs: 0, status: 200, remainingAfter: 20, outcome: "ok" }],
  traffic: { sources: [], throttled: 0, remaining: 20, limit: 30 },
  inFlight: [],
  upcoming: [],
  lists: [],
  rate: { remaining: 20, limit: 30, observedAgoMs: 500, throttledForMs: null, throttleKind: null },
};

const busy: SyncStatus = {
  ...base,
  inFlight: [
    { source: "list", startedAgoMs: 1_500, waiting: false },
    { source: "site", startedAgoMs: 900, waiting: true },
    { source: "airing", startedAgoMs: 400, waiting: true },
  ],
};

beforeEach(() => {
  signIn();
  status.mockReset();
});

afterEach(signOut);

describe("SyncProgress", () => {
  it("draws a progress bar with the run in words while requests are open", async () => {
    status.mockResolvedValue(busy);
    renderWithProviders(<SyncProgressBar />);
    const bar = await screen.findByRole("progressbar", { name: "sync.progressLabel" });
    expect(bar).toHaveAttribute("aria-valuemax", "3");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveAttribute("aria-valuetext", expect.stringMatching(/sync\.progressWorking/));
  });

  it("stays away while AniList is quiet", async () => {
    status.mockResolvedValue(base);
    renderWithProviders(<SyncProgressBar />);
    await vi.waitFor(() => expect(status).toHaveBeenCalled());
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("says the same in the phone's row and lifts what floats over it", async () => {
    status.mockResolvedValue(busy);
    const { unmount } = renderWithProviders(<SyncProgressRow />);
    expect(await screen.findByRole("status")).toHaveTextContent(/sync\.progressWorking/);
    expect(document.documentElement.style.getPropertyValue("--sync-row")).toBe("1.75rem");
    unmount();
    expect(document.documentElement.style.getPropertyValue("--sync-row")).toBe("");
  });

  it("shows nothing to someone signed out", async () => {
    signOut();
    status.mockResolvedValue(busy);
    renderWithProviders(<SyncProgressBar />);
    await new Promise((r) => setTimeout(r, 50));
    expect(status).not.toHaveBeenCalled();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
