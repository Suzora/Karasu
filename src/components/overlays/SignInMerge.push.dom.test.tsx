import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LocalEntryRow } from "@/api/anilist";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { entry, listResult, media } from "@/test/fixtures";

const api = vi.hoisted(() => ({ rows: vi.fn(), list: vi.fn(), save: vi.fn(), clear: vi.fn() }));

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  localAllEntries: () => api.rows(),
  anilistFetchList: (...args: unknown[]) => api.list(...args),
  anilistSaveEntry: (...args: unknown[]) => api.save(...args),
  localClearEntry: (...args: unknown[]) => api.clear(...args),
}));

import SignInMerge from "./SignInMerge";

/** A local row as the database fills it when only the progress was ever set. */
const local = (over: Partial<LocalEntryRow> = {}): LocalEntryRow => ({
  mediaId: 1,
  mediaType: "ANIME",
  status: "CURRENT",
  progress: 1,
  progressVolumes: 0,
  score: 0,
  repeat: 0,
  notes: "",
  private: false,
  startedAt: null,
  completedAt: null,
  updatedAt: 9_000,
  media: media({ id: 1 }),
  ...over,
});

beforeEach(() => {
  api.save.mockReset().mockResolvedValue({ queued: false, entry: null });
  api.clear.mockReset().mockResolvedValue({ queued: false, entry: null });
  api.list.mockReset().mockImplementation((_user: number, type: string) =>
    Promise.resolve(
      listResult(
        type === "ANIME"
          ? [entry({ id: 5, mediaId: 1, status: "COMPLETED", progress: 12, score: 9, notes: "theirs", repeat: 3, private: true, updatedAt: 1_000, media: media({ id: 1 }) })]
          : [],
      ),
    ),
  );
});
afterEach(signOut);

const merge = async (row: LocalEntryRow) => {
  const user = userEvent.setup({ delay: null });
  api.rows.mockResolvedValue([row]);
  signIn();
  renderWithProviders(<SignInMerge />);
  await user.click(await screen.findByRole("button", { name: "merge.run" }));
  await screen.findByText(/^merge\.done:/);
};

/** A local win replaces what the local row holds and leaves every other field of the AniList entry alone. */
describe("SignInMerge push", () => {
  it("sends no field the local row never had a value for", async () => {
    await merge(local({ startedAt: { year: null, month: null, day: null } }));
    expect(api.save.mock.calls).toEqual([[{ mediaId: 1, status: "CURRENT", progress: 1 }]]);
    expect(api.clear).toHaveBeenCalledWith(1);
  });

  it("carries every value the local row does hold", async () => {
    const held = {
      progressVolumes: 2,
      score: 7,
      repeat: 1,
      notes: "mine",
      private: true,
      startedAt: { year: 2020, month: 1, day: null },
      completedAt: { year: 2021, month: null, day: null },
    };
    await merge(local(held));
    expect(api.save.mock.calls).toEqual([[{ mediaId: 1, status: "CURRENT", progress: 1, ...held }]]);
  });
});
