import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import type { MediaListEntry } from "@/api/types";
import { useToast } from "@/stores/toast";
import { entry, listResult, media } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const list = vi.fn();
const saveOne = vi.fn();
const saveMany = vi.fn();
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchMediaList: (...args: unknown[]) => list(...args),
  saveListEntry: (...args: unknown[]) => saveOne(...args),
  bulkSaveEntries: (...args: unknown[]) => saveMany(...args),
}));

import MediaList from "@/pages/MediaList";

const named = (id: number, title: string, over: Partial<MediaListEntry>) =>
  entry({ id, updatedAt: Date.now() / 1000, media: media({ id, episodes: 12, title: { romaji: title, english: null, native: null } }), ...over });
const seen = (id: number, title: string) => named(id, title, { status: "CURRENT", progress: 12 });
const group = (entries: MediaListEntry[]) => ({
  ...listResult([]),
  lists: (["CURRENT", "COMPLETED"] as const).map((status) => ({ name: status, status, isCustomList: false, entries: entries.filter((e) => e.status === status) })),
});
const Url = () => <output data-testid="url">{useLocation().search}</output>;
const mount = (route = "/list?care=1") =>
  renderWithProviders(
    <>
      <MediaList type="ANIME" />
      <Url />
    </>,
    { route },
  );

beforeEach(() => {
  signIn();
  saveOne.mockReset().mockResolvedValue({ queued: false, entry: null });
  saveMany.mockReset().mockImplementation((entries: unknown[]) => Promise.resolve(entries.length));
  useToast.setState({ toast: null });
});
afterEach(() => signOut());

describe("The page that tidies the list", () => {
  it("is reached from the column, which says how much there is to do", async () => {
    list.mockResolvedValue(group([seen(1, "Seen"), named(2, "Plain", { status: "CURRENT", progress: 1 })]));
    mount("/list");
    const link = await screen.findByRole("button", { name: /^care\.title/ });
    expect(link).toHaveTextContent("1");
    await userEvent.click(link);
    expect(screen.getByTestId("url")).toHaveTextContent("care=1");
    expect(await screen.findByRole("region", { name: "care.finished" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /PLANNING/ }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent("?tab=PLANNING"));
  });

  it("completes the ticked ones alone, and offers to take that back", async () => {
    list.mockResolvedValue(group([seen(1, "One"), seen(2, "Two")]));
    mount();
    const region = await screen.findByRole("region", { name: "care.finished" });
    await userEvent.click(within(region).getByRole("checkbox", { name: /Two/ }));
    await userEvent.click(within(region).getByRole("button", { name: /^care\.completeThem/ }));
    await waitFor(() => expect(saveMany).toHaveBeenCalledOnce());
    expect(saveMany.mock.calls[0][0].map((e: MediaListEntry) => e.mediaId)).toEqual([1]);
    expect(saveMany.mock.calls[0][1]).toMatchObject({ status: "COMPLETED" });
    await waitFor(() => expect(useToast.getState().toast?.action?.label).toBe("receipt.undo"));
    act(() => useToast.getState().toast!.action!.run());
    await waitFor(() => expect(saveMany).toHaveBeenCalledTimes(2));
    expect(saveMany.mock.calls[1][1]).toEqual({ status: "CURRENT" });
  });

  it("writes a date only once it is confirmed, and as the day that was typed", async () => {
    list.mockResolvedValue(group([named(3, "Undated", { status: "COMPLETED", score: 8, progress: 12, completedAt: null })]));
    mount();
    const region = await screen.findByRole("region", { name: "care.undated" });
    const confirm = within(region).getByRole("button", { name: /care\.saveDateFor/ });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(region).getByLabelText(/care\.dateFor/), "2026-03-04");
    expect(saveOne).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    await waitFor(() => expect(saveOne).toHaveBeenCalledExactlyOnceWith({ mediaId: 3, completedAt: { year: 2026, month: 3, day: 4 } }));
  });

  it("pauses or drops what has been lying around", async () => {
    list.mockResolvedValue(group([named(4, "Old", { status: "CURRENT", progress: 3, updatedAt: 1_000 })]));
    mount();
    const region = await screen.findByRole("region", { name: "care.stale" });
    await userEvent.click(within(region).getByRole("button", { name: /care\.pause/ }));
    await waitFor(() => expect(saveOne).toHaveBeenCalledWith({ mediaId: 4, status: "PAUSED" }));
  });

  it("says so when there is nothing to do", async () => {
    list.mockResolvedValue(group([]));
    mount();
    expect(await screen.findByText("care.nothing")).toBeInTheDocument();
  });
});
