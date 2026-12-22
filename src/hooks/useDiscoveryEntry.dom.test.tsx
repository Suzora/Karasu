import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ListEntryStub, MediaDetail, MediaWithListStatus } from "@/api/queries";
import type { MutationResult, SaveEntryInput } from "@/api/types";
import EntryDialog from "@/components/media/EntryDialog";
import { BURST_MS } from "@/lib/writeBurst";
import { forgetAllTold } from "@/lib/sessionEntries";
import { useToast } from "@/stores/toast";
import { media as fixture } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const answers: { input: SaveEntryInput; land: (r: MutationResult) => void; fail: (e: Error) => void }[] = [];

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  saveListEntry: (input: SaveEntryInput) => new Promise((land, fail) => answers.push({ input, land, fail })),
}));

import { useDiscoveryEntry } from "./useDiscoveryEntry";

const stub: ListEntryStub = { id: 7, status: "CURRENT", progress: 3, score: 0, repeat: 0, notes: null };
const title = (over: Partial<MediaWithListStatus> = {}) =>
  ({ ...fixture({ id: 21 }), type: "ANIME", episodes: 24, chapters: null, volumes: null, mediaListEntry: stub, ...over }) as MediaWithListStatus;

/** A discovery card's own wiring, for a title whose list has not been read in this session. */
function Card({ media }: { media: MediaWithListStatus }) {
  const { entry, send } = useDiscoveryEntry(media);
  return (
    <EntryDialog
      media={media}
      entry={entry}
      onClose={() => {}}
      onAdd={(status) => send({ mediaId: media.id, status })}
      onWrite={(patch) => send({ mediaId: media.id, ...patch })}
    />
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const echo = (over: Partial<ListEntryStub>) =>
  ({ queued: false, entry: { ...stub, mediaId: 21, updatedAt: 1, ...over } }) as MutationResult;
const count = (name = "common.progress") => screen.getByRole("spinbutton", { name });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  answers.length = 0;
  signIn();
});

afterEach(() => {
  signOut();
  forgetAllTold();
  useToast.setState({ toast: null });
  vi.useRealTimers();
});

describe("useDiscoveryEntry", () => {
  const start = (media = title()) => {
    const user = userEvent.setup({ delay: null });
    const view = renderWithProviders(<Card media={media} />);
    const more = async (nth = 0) => {
      await user.click(screen.getAllByRole("button", { name: "detail.progressMore" })[nth]);
      await pass(BURST_MS);
    };
    return { ...view, user, more };
  };

  it("counts on from a step already sent when the answer to an earlier one arrives", async () => {
    const { more } = start();
    await more();
    await more();
    await act(async () => answers[0].land(echo({ progress: 4 })));
    await pass(10);
    expect(count()).toHaveValue(5);
    await more();
    expect(answers.map((a) => a.input.progress)).toEqual([4, 5, 6]);
  });

  it("puts back what was last saved when a save fails, and says so", async () => {
    const { more } = start();
    await more();
    await act(async () => answers[0].land(echo({ progress: 4 })));
    await more();
    await act(async () => answers[1].fail(new Error("refused")));
    await pass(10);
    expect(count()).toHaveValue(4);
    expect(useToast.getState().toast).toMatchObject({ kind: "error", text: "receipt.failed" });
  });

  it("keeps a step sent before the first add is answered", async () => {
    const { user, more } = start(title({ mediaListEntry: null }));
    await user.click(screen.getByRole("button", { name: "status.ANIME.CURRENT" }));
    await more();
    await act(async () => answers[0].land(echo({ progress: 0 })));
    await pass(10);
    expect(count()).toHaveValue(1);
  });

  it("keeps the volume count, which the answer to a save does not carry", async () => {
    const { more } = start(title({ type: "MANGA", episodes: null }));
    await more(1);
    await act(async () => answers[0].land(echo({})));
    await pass(10);
    expect(count("common.volumes")).toHaveValue(1);
  });

  it("carries its saves over to the title's visited page in the order they were made", async () => {
    const { more, queryClient } = start();
    queryClient.setDefaultOptions({ queries: { gcTime: Infinity } });
    queryClient.setQueryData(["mediaDetail", 21], { id: 21, mediaListEntry: stub } as MediaDetail);
    await more();
    await more();
    await act(async () => answers[1].land({ queued: true, entry: null }));
    await act(async () => answers[0].land(echo({ progress: 4 })));
    await pass(10);
    expect(queryClient.getQueryData<MediaDetail>(["mediaDetail", 21])?.mediaListEntry?.progress).toBe(5);
  });

  /** A step's save changes the entry while the next field is being typed in, and says nothing about that field. */
  it("keeps a rewatch count still being typed when a step goes out", async () => {
    const { user } = start();
    await user.click(screen.getByRole("button", { name: "detail.progressMore" }));
    const field = screen.getByLabelText("entry.rewatches");
    await user.clear(field);
    await user.type(field, "2");
    await pass(BURST_MS);
    expect(field).toHaveValue(2);
    await user.tab();
    expect(answers.map((a) => a.input)).toEqual([{ mediaId: 21, progress: 4 }, { mediaId: 21, repeat: 2 }]);
  });
});
