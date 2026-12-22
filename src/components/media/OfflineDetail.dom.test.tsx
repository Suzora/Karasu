import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MutationResult, SaveEntryInput } from "@/api/types";
import { entry, listResult, media } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const save = vi.hoisted(() => vi.fn<(input: SaveEntryInput) => Promise<MutationResult>>());
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  saveListEntry: save,
}));

import { OfflineDetail } from "./OfflineDetail";

afterEach(() => {
  cleanup();
  signOut();
});

describe("OfflineDetail", () => {
  /** Two episodes seen offline are two presses, and each has to count from the one before it. */
  it("shows the new count after +1 and counts the next one from it", async () => {
    save.mockResolvedValue({ queued: true, entry: null });
    const viewer = signIn();
    const { queryClient, rerender } = renderWithProviders(<p />);
    queryClient.setQueryDefaults(["mediaList"], { gcTime: Infinity });
    queryClient.setQueryData(["mediaList", "ANIME", viewer.id], listResult([entry({ progress: 5, media: media({ episodes: 12 }) })]));
    rerender(<OfflineDetail mediaId={1} onRetry={vi.fn()} />);
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole("button", { name: "common.plusOne" }));
    expect(await screen.findByText('detail.offlineProgress:{"progress":6,"total":12}')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "common.plusOne" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "common.plusOne" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map(([input]) => input.progress)).toEqual([6, 7]);
  });
});
