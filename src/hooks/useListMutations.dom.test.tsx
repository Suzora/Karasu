import { afterEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import type { MediaListStatus, MutationResult } from "@/api/types";
import { entry, listResult, media } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { forgetAllTold, toldEntry } from "@/lib/sessionEntries";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  saveListEntry: vi.fn(() =>
    Promise.resolve<MutationResult>({
      queued: false,
      entry: { id: 90, mediaId: 7, status: "PLANNING", progress: 0, score: 0, repeat: 0, notes: null, updatedAt: 0 },
    }),
  ),
  deleteListEntry: vi.fn(() => Promise.resolve<MutationResult>({ queued: false, entry: null })),
}));

import { saveListEntry } from "@/api/anilist";
import { useFinished } from "@/stores/finished";
import { useToast } from "@/stores/toast";
import { useListMutations } from "./useListMutations";

const probe: { hook?: ReturnType<typeof useListMutations> } = {};
function Probe({ userId }: { userId: number }) {
  probe.hook = useListMutations(userId, "ANIME");
  return null;
}

afterEach(() => {
  signOut();
  forgetAllTold();
});

/** The discovery cards read the list, so what the list cannot show after a write has to be said to them. */
describe("useListMutations tells the discovery cards", () => {
  it("that a removed title is gone, since a search response still names it as listed", async () => {
    const viewer = signIn();
    const { queryClient } = renderWithProviders(<Probe userId={viewer.id} />);
    queryClient.setQueryData(["mediaList", "ANIME", viewer.id], listResult([entry({ id: 40, media: media({ id: 21 }) })]));

    act(() => probe.hook!.remove.mutate(40));

    await waitFor(() => expect(toldEntry(viewer.id, 21)).toBeNull());
  });

  it("that a first add the list cannot hold yet is on the list, with the entry AniList answered", async () => {
    const viewer = signIn();
    const { queryClient } = renderWithProviders(<Probe userId={viewer.id} />);
    queryClient.setQueryData(["mediaList", "ANIME", viewer.id], listResult([entry({ id: 40, media: media({ id: 21 }) })]));

    act(() => probe.hook!.save.mutate({ mediaId: 7, status: "PLANNING" }));

    await waitFor(() => expect(toldEntry(viewer.id, 7)).toMatchObject({ id: 90, status: "PLANNING" }));
  });

  it("nothing about an edit of a listed title, which the list itself now shows", async () => {
    const viewer = signIn();
    const { queryClient } = renderWithProviders(<Probe userId={viewer.id} />);
    queryClient.setQueryData(["mediaList", "ANIME", viewer.id], listResult([entry({ id: 40, media: media({ id: 21 }) })]));

    act(() => probe.hook!.save.mutate({ mediaId: 21, progress: 4 }));

    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(toldEntry(viewer.id, 21)).toBeUndefined();
  });
});

/** Feathers fall for a title a person finished and AniList has taken, and for nothing else. */
describe("useListMutations celebrates a finished title", () => {
  const start = () => {
    const viewer = signIn();
    const { queryClient } = renderWithProviders(<Probe userId={viewer.id} />);
    // Nothing observes the list here, so the tests' gcTime of zero would drop it before the Undo reads it.
    queryClient.setDefaultOptions({ queries: { gcTime: Infinity } });
    queryClient.setQueryData(
      ["mediaList", "ANIME", viewer.id],
      listResult([entry({ id: 40, status: "CURRENT", media: media({ id: 21 }) })]),
    );
    useFinished.setState({ last: null });
    useToast.setState({ toast: null });
    return queryClient;
  };
  const settled = async (qc: ReturnType<typeof start>) => {
    await act(async () => {});
    await waitFor(() => expect(qc.isMutating()).toBe(0));
  };

  it("once its save has landed", async () => {
    const qc = start();
    act(() => probe.hook!.save.mutate({ mediaId: 21, status: "COMPLETED" }));
    await settled(qc);
    expect(useFinished.getState().last?.run).toBe(1);
  });

  it("but not while the save only waits in the queue", async () => {
    const qc = start();
    vi.mocked(saveListEntry).mockResolvedValueOnce({ queued: true, entry: null });
    act(() => probe.hook!.save.mutate({ mediaId: 21, status: "COMPLETED" }));
    await settled(qc);
    expect(useFinished.getState().last).toBeNull();
  });

  it("nor when an Undo puts it back on Completed", async () => {
    const qc = start();
    const listed = (status: MediaListStatus) =>
      qc.setQueriesData({ queryKey: ["mediaList"] }, listResult([entry({ id: 40, status, media: media({ id: 21 }) })]));
    listed("COMPLETED");
    act(() => probe.hook!.save.mutate({ mediaId: 21, status: "PAUSED" }));
    await settled(qc);
    await waitFor(() => expect(useToast.getState().toast?.action).toBeDefined());
    listed("PAUSED");
    act(() => useToast.getState().toast!.action!.run());
    await waitFor(() => expect(saveListEntry).toHaveBeenCalledTimes(2));
    await settled(qc);
    expect(saveListEntry).toHaveBeenLastCalledWith(expect.objectContaining({ status: "COMPLETED" }));
    expect(useFinished.getState().last).toBeNull();
  });
});
