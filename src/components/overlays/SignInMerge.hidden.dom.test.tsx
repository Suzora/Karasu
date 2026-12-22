import { afterEach, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LocalEntryRow } from "@/api/anilist";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { entry, listResult, media } from "@/test/fixtures";

const api = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), clear: vi.fn() }));

const row: LocalEntryRow = {
  mediaId: 1,
  mediaType: "ANIME",
  status: "CURRENT",
  progress: 2,
  progressVolumes: 0,
  score: 0,
  repeat: 0,
  notes: "",
  private: false,
  startedAt: null,
  completedAt: null,
  updatedAt: 9_000,
  media: media({ id: 1 }),
};

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  localAllEntries: () => Promise.resolve([row]),
  anilistFetchList: (...args: unknown[]) => api.list(...args),
  anilistSaveEntry: (...args: unknown[]) => api.save(...args),
  localClearEntry: (...args: unknown[]) => api.clear(...args),
}));

import SignInMerge from "./SignInMerge";

afterEach(signOut);

/** An entry hidden from the status lists arrives in custom-list groups alone, and is still an entry AniList has. */
it("keeps AniList's version of an entry that only a custom list shows", async () => {
  const user = userEvent.setup({ delay: null });
  const hidden = entry({ mediaId: 1, status: "COMPLETED", progress: 12, score: 9, hiddenFromStatusLists: true, media: media({ id: 1 }) });
  api.list.mockImplementation((_user: number, type: string) =>
    Promise.resolve(
      listResult([], {
        lists: type === "ANIME" ? [{ name: "Ghibli", status: null, isCustomList: true, entries: [hidden] }] : [],
      }),
    ),
  );
  api.save.mockResolvedValue({ queued: false, entry: null });
  api.clear.mockResolvedValue({ queued: false, entry: null });
  signIn();
  renderWithProviders(<SignInMerge />);
  await user.click(await screen.findByRole("radio", { name: "merge.strategy.anilist" }));
  await user.click(screen.getByRole("button", { name: "merge.run" }));
  await screen.findByText(/^merge\.done:/);
  expect(api.save).not.toHaveBeenCalled();
  expect(api.clear).toHaveBeenCalledWith(1);
});

/** Named as a conflict, so the strategy the user picks is the one that decides it. */
it("lists such an entry as a conflict", async () => {
  signIn();
  renderWithProviders(<SignInMerge />);
  expect(await screen.findByText(/^merge\.summary:/)).toHaveTextContent('"add":0,"conflicts":1');
});
