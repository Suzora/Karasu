import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { MediaDetail } from "@/api/queries";
import type { MutationResult, SaveEntryInput } from "@/api/types";
import { Popover } from "@/components/ui/popover";
import { checkA11y } from "@/test/a11y";
import { renderWithProviders, signIn, signOut, useLocalProfile } from "@/test/render";

const save = vi.fn<(input: SaveEntryInput, media?: unknown) => Promise<MutationResult>>();

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  saveListEntry: (input: SaveEntryInput, media?: unknown) => save(input, media),
}));

import { StatusMenu } from "./StatusMenu";
import { useListMutations } from "@/hooks/useListMutations";
import { BURST_MS } from "@/lib/writeBurst";

/** Only the fields the menu and the completion fill read; the rest of a detail is the page's business. */
const media = {
  id: 42,
  type: "ANIME",
  title: { romaji: "Sparks of Tomorrow", english: null, native: null },
  episodes: 13,
  chapters: null,
  volumes: null,
  averageScore: 76,
  stats: {
    scoreDistribution: [36, 27, 56, 100, 189, 294, 684, 926, 944, 522].map((amount, i) => ({ score: (i + 1) * 10, amount })),
    statusDistribution: null,
  },
  mediaListEntry: { id: 7, status: "CURRENT", progress: 11, score: 0, repeat: 0, notes: null },
} as unknown as MediaDetail;

const echo = (over: Record<string, unknown>) =>
  ({
    queued: false,
    entry: { id: 7, mediaId: 42, status: "CURRENT", progress: 11, score: 0, repeat: 0, notes: null, updatedAt: 1, ...over },
  }) as MutationResult;

/** The page's wiring: the entry is read back from the detail query, so an optimistic patch shows as it would there. */
function Page({ detail, variant }: { detail: MediaDetail; variant: "sheet" | "dropdown" }) {
  const { data } = useQuery({ queryKey: ["mediaDetail", 42], queryFn: () => detail, initialData: detail, staleTime: Infinity });
  const entry = data.mediaListEntry;
  return (
    <StatusMenu
      media={data}
      entry={entry}
      progressLabel={entry ? `· ${entry.progress} / 13` : null}
      variant={variant}
    />
  );
}

function mount(detail: MediaDetail = media, variant: "sheet" | "dropdown" = "sheet") {
  return renderWithProviders(<Page detail={detail} variant={variant} />);
}

const offList = { ...media, mediaListEntry: null } as MediaDetail;

/** jsdom has no `PointerEvent`; the hover reads only the type. */
function pointer(type: string, pointerType: string): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  return event;
}

/** The status button on a listed title; the add split's chevron on one that is not. */
async function open() {
  const user = userEvent.setup({ delay: null });
  await user.click(screen.queryByTitle("actions.changeStatus") ?? screen.getByTitle("detail.chooseStatus"));
  return { user, sheet: await screen.findByRole("dialog") };
}

/** The popover's hover timers on a fake clock, so a test passes them without waiting them out on the wall clock. */
function fakeClock() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function pick(label: string) {
  const { user, sheet } = await open();
  await user.click(within(sheet).getByRole("button", { name: label }));
}

const copy = (qc: { getQueryData: (k: unknown[]) => unknown }) =>
  (qc.getQueryData(["mediaDetail", 42]) as MediaDetail | undefined)?.mediaListEntry;

beforeEach(() => {
  save.mockReset();
  signIn();
});

afterEach(() => {
  cleanup();
  signOut();
  vi.useRealTimers();
});

describe("StatusMenu", () => {
  it("names the entry's status and progress, and opens the six statuses with the current one pressed", async () => {
    mount();
    const trigger = screen.getByTitle("actions.changeStatus");
    expect(trigger).toHaveTextContent("status.ANIME.CURRENT· 11 / 13");
    const { sheet } = await open();
    const statuses = within(within(sheet).getByRole("group", { name: "common.status" })).getAllByRole("button");
    expect(statuses.map((o) => o.textContent)).toEqual([
      "status.ANIME.CURRENT",
      "status.ANIME.REPEATING",
      "status.ANIME.COMPLETED",
      "status.ANIME.PAUSED",
      "status.ANIME.DROPPED",
      "status.ANIME.PLANNING",
    ]);
    expect(within(sheet).getByRole("button", { name: "status.ANIME.CURRENT" })).toHaveAttribute("aria-pressed", "true");
    expect(await checkA11y(document.body)).toHaveNoViolations();
  });

  /** The same fill the editor and the list apply, so a move into Completed from here also finishes the count. */
  it("moves the entry, filling the episode count on the way into Completed, and shows it at once", async () => {
    let land!: (r: MutationResult) => void;
    save.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const { queryClient } = mount();
    await pick("status.ANIME.COMPLETED");
    expect(save).toHaveBeenCalledWith({ mediaId: 42, status: "COMPLETED", progress: 13 }, undefined);
    // Before the write answers: the page's own copy already says where the entry went.
    expect(copy(queryClient)).toMatchObject({ status: "COMPLETED", progress: 13 });
    land(echo({ status: "COMPLETED", progress: 13, score: 9 }));
    await waitFor(() => expect(copy(queryClient)).toMatchObject({ status: "COMPLETED", progress: 13, score: 9 }));
  });

  it("puts the page's copy back when the write fails", async () => {
    save.mockRejectedValue(new Error("offline and not queued"));
    const { queryClient } = mount();
    await pick("status.ANIME.PAUSED");
    await waitFor(() => expect(copy(queryClient)).toMatchObject({ status: "CURRENT", progress: 11 }));
  });

  it("does not write when the status picked is the one the entry already has", async () => {
    mount();
    await pick("status.ANIME.CURRENT");
    expect(save).not.toHaveBeenCalled();
  });

  /** A new local entry is refused without its media object, which the list hook's save never sends. */
  it("adds a title that is not on the list with the status chosen from the chevron, carrying its media", async () => {
    save.mockResolvedValue(echo({ status: "CURRENT", progress: 0 }));
    const { queryClient } = mount(offList);
    const { user, sheet } = await open();
    // Not on the list: only the statuses to add it with, the default marked in its place, and nothing to count yet.
    expect(within(sheet).getByRole("group", { name: "detail.addAs" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /^status\.ANIME\.PLANNING/ })).toHaveTextContent("detail.defaultStatus");
    expect(within(sheet).queryByRole("spinbutton")).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "status.ANIME.CURRENT" }));
    expect(save).toHaveBeenCalledWith({ mediaId: 42, status: "CURRENT" }, offList);
    await waitFor(() => expect(copy(queryClient)).toMatchObject({ status: "CURRENT" }));
    // Added, the rest of the editor opens up in the same sheet.
    expect(await within(sheet).findByRole("spinbutton", { name: "common.progress" })).toBeInTheDocument();
    expect(await checkA11y(document.body)).toHaveNoViolations();
  });

  /** The setting "Default status" decides a one-press add here as it does on a card, the menu and the library. */
  it("adds with the default status straight from the button, completing the count when the default is Completed", async () => {
    save.mockResolvedValue(echo({ status: "COMPLETED", progress: 13 }));
    localStorage.setItem("karasu-default-add-status", "COMPLETED");
    try {
      mount(offList);
      const user = userEvent.setup({ delay: null });
      await user.click(screen.getByRole("button", { name: "detail.addToList" }));
      expect(save).toHaveBeenCalledWith({ mediaId: 42, status: "COMPLETED", progress: 13 }, offList);
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      localStorage.removeItem("karasu-default-add-status");
    }
  });

  /** A resting mouse opens the choice without taking focus, and leaving it closes it; a finger never hovers. */
  it("opens the add choice under a resting mouse and closes it when the mouse leaves, and ignores a touch", async () => {
    fakeClock();
    mount(offList, "dropdown");
    const split = screen.getByRole("button", { name: "detail.addToList" }).parentElement!;
    act(() => void split.dispatchEvent(pointer("pointerenter", "touch")));
    await pass(300);
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => void split.dispatchEvent(pointer("pointerenter", "mouse")));
    const panel = await screen.findByRole("dialog");
    expect(panel).not.toContainElement(document.activeElement as HTMLElement);
    act(() => void split.dispatchEvent(pointer("pointerleave", "mouse")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).not.toHaveBeenCalled();
  });

  /** The add button leaves once the entry lands, so the status button that replaces it takes the keyboard over. */
  it("hands focus from the one-press add to the status button that replaces it", async () => {
    save.mockResolvedValue(echo({ status: "PLANNING", progress: 0 }));
    mount(offList, "dropdown");
    const user = userEvent.setup({ delay: null });
    screen.getByRole("button", { name: "detail.addToList" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTitle("actions.changeStatus")).toHaveFocus());
  });

  /** The chevron becomes the status button in place, so the sheet's return of focus finds it still in the page. */
  it("returns focus to the status button after an add from the chooser", async () => {
    save.mockResolvedValue(echo({ status: "CURRENT", progress: 0 }));
    mount(offList, "sheet");
    const user = userEvent.setup({ delay: null });
    screen.getByTitle("detail.chooseStatus").focus();
    await user.keyboard("{Enter}");
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "status.ANIME.CURRENT" }));
    await within(sheet).findByRole("spinbutton", { name: "common.progress" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByTitle("actions.changeStatus")).toHaveFocus());
  });

  /** Closed while its add is still out, the chooser hands focus to the chevron, which then becomes the status button. */
  it("keeps focus on the chevron when the chooser closes before its add lands", async () => {
    for (const variant of ["sheet", "dropdown"] as const) {
      let land: (r: MutationResult) => void = () => {};
      save.mockImplementation(() => new Promise<MutationResult>((r) => (land = r)));
      mount(offList, variant);
      const user = userEvent.setup({ delay: null });
      screen.getByTitle("detail.chooseStatus").focus();
      await user.keyboard("{Enter}");
      const panel = await screen.findByRole("dialog");
      within(panel).getByRole("button", { name: "status.ANIME.CURRENT" }).focus();
      await user.keyboard("{Enter}");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(screen.getByTitle("detail.chooseStatus")).toHaveFocus());
      await act(async () => land(echo({ status: "CURRENT", progress: 0 })));
      await waitFor(() => expect(screen.getByTitle("actions.changeStatus")).toHaveFocus());
      cleanup();
    }
  });

  /** A queued add names no entry, so the hand-over is dropped rather than firing whenever one turns up later. */
  it("takes no focus later when the one-press add was only queued", async () => {
    save.mockResolvedValue({ queued: true, entry: null } as unknown as MutationResult);
    const { queryClient } = mount(offList, "dropdown");
    const user = userEvent.setup({ delay: null });
    screen.getByRole("button", { name: "detail.addToList" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "detail.addToList" })).not.toHaveAttribute("aria-disabled", "true"));
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => {
      queryClient.setQueryData(["mediaDetail", 42], { ...offList, mediaListEntry: media.mediaListEntry });
    });
    expect(await screen.findByTitle("actions.changeStatus")).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  /** Working in a panel the mouse opened makes it a pressed one: leaving keeps it, and closing hands focus back. */
  it("keeps a hover-opened choice once it is used, and returns focus from it", async () => {
    fakeClock();
    save.mockResolvedValue(echo({ status: "CURRENT", progress: 0 }));
    mount(offList, "dropdown");
    const user = userEvent.setup({ delay: null });
    const split = screen.getByRole("button", { name: "detail.addToList" }).parentElement!;
    act(() => void split.dispatchEvent(pointer("pointerenter", "mouse")));
    const panel = await screen.findByRole("dialog");
    act(() => void panel.dispatchEvent(pointer("pointerenter", "mouse")));
    await user.click(within(panel).getByRole("button", { name: "status.ANIME.CURRENT" }));
    act(() => void panel.dispatchEvent(pointer("pointerleave", "mouse")));
    await within(panel).findByRole("spinbutton", { name: "common.progress" });
    await pass(300);
    expect(screen.getByRole("dialog")).toBe(panel);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByTitle("actions.changeStatus")).toHaveFocus());
  });

  /** A press decides before a resting mouse does, and an add in flight offers no second one to race it. */
  it("opens no choice after a press on the add or while the add is out", async () => {
    fakeClock();
    let land: (r: MutationResult) => void = () => {};
    save.mockImplementation(() => new Promise<MutationResult>((r) => (land = r)));
    mount(offList, "dropdown");
    const add = screen.getByRole("button", { name: "detail.addToList" });
    const split = add.parentElement!;
    act(() => void split.dispatchEvent(pointer("pointerenter", "mouse")));
    act(() => void split.dispatchEvent(pointer("pointerdown", "mouse")));
    act(() => add.click());
    await pass(300);
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => void split.dispatchEvent(pointer("pointerleave", "mouse")));
    act(() => void split.dispatchEvent(pointer("pointerenter", "mouse")));
    await pass(300);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => add.click());
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => land(echo({ status: "PLANNING", progress: 0 })));
    expect(await screen.findByTitle("actions.changeStatus")).toBeInTheDocument();
  });

  /** A hover open waits for another panel's unwind; if the mouse has gone by then, it must not open on its own. */
  it("drops a hover open that waited behind another panel once the mouse has left", async () => {
    fakeClock();
    mount(offList, "dropdown");
    renderWithProviders(
      <Popover label="Bell" variant="dropdown" renderTrigger={(p) => <button type="button" {...p}>Bell</button>}>
        {() => <p>notifications</p>}
      </Popover>,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Bell" }));
    await screen.findByRole("dialog", { name: "Bell" });
    const split = screen.getByRole("button", { name: "detail.addToList" }).parentElement!;
    act(() => void split.dispatchEvent(pointer("pointerenter", "mouse")));
    await pass(200);
    act(() => void split.dispatchEvent(pointer("pointerleave", "mouse")));
    // Past the leave's own close timer, which would otherwise hide an open that landed early.
    await pass(300);
    await user.click(screen.getByRole("button", { name: "Bell" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Bell" })).toBeNull());
    await pass(400);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  /** The local echo carries ids and a timestamp only; taking it as the entry would name a status it does not have. */
  it("keeps the page's copy when the echo does not say the status", async () => {
    // Cast, because the type promises the AniList echo's fields and this is exactly the answer that lacks them.
    save.mockResolvedValue({ queued: false, entry: { id: 42, mediaId: 42, updatedAt: 1 } } as unknown as MutationResult);
    const { queryClient } = mount(offList);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "detail.addToList" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(copy(queryClient)).toBeNull();
  });

  /** A long show stepped a tap at a time is one save after the pause, not one per tap into AniList's rate limit. */
  it("saves a run of steps once, with the count it ended on", async () => {
    fakeClock();
    save.mockImplementation((input) => Promise.resolve(echo({ progress: input.progress })));
    const { queryClient } = mount();
    const { user, sheet } = await open();
    for (let i = 0; i < 5; i++) await user.click(within(sheet).getByRole("button", { name: "detail.progressLess" }));
    for (let i = 0; i < 2; i++) await user.click(within(sheet).getByRole("button", { name: "detail.progressMore" }));
    expect(copy(queryClient)).toMatchObject({ progress: 8 });
    expect(save).not.toHaveBeenCalled();
    await pass(BURST_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 8 }, undefined);
  });

  it("sends pending steps with a status picked before the pause, in one save", async () => {
    fakeClock();
    save.mockImplementation((input) => Promise.resolve(echo({ progress: input.progress, status: input.status })));
    mount();
    const { user, sheet } = await open();
    await user.click(within(sheet).getByRole("button", { name: "detail.progressMore" }));
    await user.click(within(sheet).getByRole("button", { name: "status.ANIME.PAUSED" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 12, status: "PAUSED" }, undefined);
    await pass(BURST_MS);
    expect(save).toHaveBeenCalledTimes(1);
  });

  /** A typed count is one write when the field is left, not one per keystroke. */
  it("saves a typed count once the field is left, and when the back gesture closes the sheet on it", async () => {
    fakeClock();
    save.mockImplementation((input) => Promise.resolve(echo({ progress: input.progress })));
    mount();
    const { user, sheet } = await open();
    const field = within(sheet).getByRole("spinbutton", { name: "common.progress" });
    await user.clear(field);
    await user.type(field, "5");
    await user.tab();
    await pass(BURST_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 5 }, undefined);

    // Android's back gesture closes the sheet with the field still focused, and an unmounted field sends no blur.
    await user.clear(field);
    await user.type(field, "7");
    window.history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await pass(BURST_MS);
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 7 }, undefined);
  });

  /** The bars are the community's own histogram, and the line under them says where its mean sits and on how many. */
  it("scores from a bar of the community histogram and says what the community gave", async () => {
    save.mockImplementation((input) => Promise.resolve(echo({ score: input.score })));
    mount();
    const { user, sheet } = await open();
    expect(within(sheet).getByText('detail.communityMean:{"mean":"7.6","count":"3,778"}')).toBeInTheDocument();
    await user.click(within(sheet).getByRole("button", { name: "8" }));
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, score: 8 }, undefined);
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "8" })).toHaveAttribute("aria-pressed", "true"));
    // The score given pressed again clears it.
    await user.click(within(sheet).getByRole("button", { name: "8" }));
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, score: 0 }, undefined);
  });

  it("saves rewatches, tags and notes together from behind the fold", async () => {
    save.mockImplementation(() => Promise.resolve(echo({})));
    mount();
    const { user, sheet } = await open();
    await user.click(within(sheet).getByRole("button", { name: "detail.moreAnime" }));
    await user.click(within(sheet).getByRole("button", { name: "entry.addRepeat" }));
    await user.type(within(sheet).getByRole("textbox", { name: "entry.notes" }), "rewatch in spring");
    expect(save).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole("button", { name: "common.save" }));
    expect(save).toHaveBeenLastCalledWith({ mediaId: 42, repeat: 1, notes: "rewatch in spring" }, undefined);
  });

  it("says who can read the notes, for an account and for a local list", async () => {
    const fold = async () => {
      mount();
      const { user, sheet } = await open();
      await user.click(within(sheet).getByRole("button", { name: "detail.moreAnime" }));
      return within(sheet).getByRole("textbox", { name: "entry.notes" });
    };
    expect(await fold()).toHaveAttribute("placeholder", "entry.notesPlaceholder");
    cleanup();
    signOut();
    useLocalProfile();
    expect(await fold()).toHaveAttribute("placeholder", "entry.notesPlaceholderLocal");
  });

  describe("with a slow answer", () => {
    /** Two saves held open: a step sent, and another tapped while the first is still out. */
    async function twoSteps() {
      fakeClock();
      const answers: { land: (r: MutationResult) => void; fail: (e: Error) => void }[] = [];
      save.mockImplementation(() => new Promise((land, fail) => answers.push({ land, fail })));
      const { queryClient } = mount();
      const { user, sheet } = await open();
      const less = () => user.click(within(sheet).getByRole("button", { name: "detail.progressLess" }));
      await less();
      await pass(BURST_MS);
      await less();
      return { answers, less, progress: () => copy(queryClient)?.progress, entry: () => copy(queryClient) };
    }

    it("keeps a step tapped while an earlier save was out, and counts the next one from it", async () => {
      const { answers, less, progress } = await twoSteps();
      await act(async () => answers[0].land(echo({ progress: 10 })));
      expect(progress()).toBe(9);
      await less();
      await pass(BURST_MS);
      expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 8 }, undefined);
      await act(async () => answers[1].land(echo({ progress: 8, score: 5 })));
      await waitFor(() => expect(progress()).toBe(8));
    });

    it("ignores an older save answered after the newest one", async () => {
      const { answers, entry } = await twoSteps();
      await pass(BURST_MS);
      await act(async () => answers[1].land(echo({ progress: 9, score: 5 })));
      await act(async () => answers[0].land(echo({ progress: 10 })));
      await pass(10);
      expect(entry()).toMatchObject({ progress: 9, score: 5 });
    });

    it("keeps the newer step when an earlier save fails, and falls back to what was last saved when it fails too", async () => {
      const { answers, progress } = await twoSteps();
      await act(async () => answers[0].fail(new Error("refused")));
      await pass(10);
      expect(progress()).toBe(9);
      await pass(BURST_MS);
      await act(async () => answers[1].fail(new Error("refused")));
      await waitFor(() => expect(progress()).toBe(11));
    });

    it("takes an earlier save that lands after the newest one failed, and counts on from it", async () => {
      const { answers, less, progress } = await twoSteps();
      await pass(BURST_MS);
      await act(async () => answers[1].fail(new Error("refused")));
      // The earlier save is still out, so the page falls back to its step and not behind it.
      await waitFor(() => expect(progress()).toBe(10));
      await act(async () => answers[0].land(echo({ progress: 10 })));
      await pass(10);
      expect(progress()).toBe(10);
      await less();
      await pass(BURST_MS);
      expect(save).toHaveBeenLastCalledWith({ mediaId: 42, progress: 9 }, undefined);
    });

    it("keeps a step tapped after the newest save failed when the earlier one lands, and falls back to that one", async () => {
      const { answers, less, progress } = await twoSteps();
      await pass(BURST_MS);
      await act(async () => answers[1].fail(new Error("refused")));
      await waitFor(() => expect(progress()).toBe(10));
      await less();
      await act(async () => answers[0].land(echo({ progress: 10 })));
      await pass(10);
      expect(progress()).toBe(9);
      await pass(BURST_MS);
      await act(async () => answers[2].fail(new Error("refused")));
      await waitFor(() => expect(progress()).toBe(10));
    });

    it("falls back to the earlier save when only the newer one fails", async () => {
      const { answers, progress } = await twoSteps();
      await act(async () => answers[0].land(echo({ progress: 10 })));
      await pass(BURST_MS);
      await act(async () => answers[1].fail(new Error("refused")));
      await waitFor(() => expect(progress()).toBe(10));
    });

    /** A score goes out at once and a step after it, so two saves of different fields can be answered in either order. */
    it.each([
      ["with entries", echo({ progress: 11, score: 8 }), echo({ progress: 12 })],
      ["with the score taken late by AniList", echo({ progress: 12, score: 8 }), echo({ progress: 12 })],
      ["only queued", { queued: true, entry: null } as MutationResult, { queued: true, entry: null } as MutationResult],
    ])("keeps a score and a step whose saves are answered the other way round, %s", async (_name, scored, stepped) => {
      fakeClock();
      const answers: ((r: MutationResult) => void)[] = [];
      save.mockImplementation(() => new Promise((land) => answers.push(land)));
      const { queryClient } = mount();
      const { user, sheet } = await open();
      await user.click(within(sheet).getByRole("button", { name: "8" }));
      await user.click(within(sheet).getByRole("button", { name: "detail.progressMore" }));
      await pass(BURST_MS);
      expect(answers).toHaveLength(2);
      await act(async () => answers[1](stepped));
      await pass(10);
      expect(copy(queryClient)).toMatchObject({ progress: 12, score: 8 });
      await act(async () => answers[0](scored));
      await pass(10);
      expect(copy(queryClient)).toMatchObject({ progress: 12, score: 8 });
    });

    it("keeps an Undo made while another save is out", async () => {
      fakeClock();
      const answers: ((r: MutationResult) => void)[] = [];
      save.mockImplementation(() => new Promise((land) => answers.push(land)));
      const Elsewhere = () => {
        const { save: elsewhere } = useListMutations(1, "ANIME");
        return <button onClick={() => elsewhere.mutate({ mediaId: 42, progress: 11 })}>undo</button>;
      };
      const { queryClient } = renderWithProviders(
        <>
          <Page detail={media} variant="sheet" />
          <Elsewhere />
        </>,
      );
      const { user, sheet } = await open();
      await user.click(within(sheet).getByRole("button", { name: "detail.progressMore" }));
      await pass(BURST_MS);
      await act(async () => answers[0](echo({ progress: 12 })));
      await user.click(within(sheet).getByRole("button", { name: "8" }));
      await act(async () => screen.getByText("undo").click());
      await act(async () => answers[1](echo({ progress: 12, score: 8 })));
      await pass(10);
      expect(copy(queryClient)).toMatchObject({ progress: 11, score: 8 });
    });
  });
});
