import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, act, fireEvent, screen, within } from "@testing-library/react";
import ActionHost from "./ActionHost";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { useNowPlaying } from "@/stores/nowPlaying";
import { useAiringMutes } from "@/stores/airingMutes";
import { entry, listResult, media } from "@/test/fixtures";
import type { ListResult } from "@/api/types";
import { BURST_MS } from "@/lib/writeBurst";
import { forgetTold, noteAdded } from "@/lib/sessionEntries";
import type { ListEntryStub } from "@/api/queries";

const saveListEntry = vi.hoisted(() => vi.fn(() => Promise.resolve({ queued: false })));
const deleteListEntry = vi.hoisted(() => vi.fn(() => Promise.resolve({ queued: false, entry: null })));
const setAiringMute = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
vi.mock("@/api/anilist", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/anilist")>()),
  saveListEntry,
  deleteListEntry,
  setAiringMute,
  isTauri: true,
}));

// Three episodes in, so a "+1" lands on 4 and the assertions below can name it.
const ENTRY = entry({ progress: 3, media: media({ title: { romaji: "Cowboy Bebop", english: null, native: null } }) });
const LIST = listResult([ENTRY]);

/** A card as the three emitters render it: an id, a type, and a title, and nothing about the entry's state. */
function card(id = "1", title = "Cowboy Bebop"): HTMLElement {
  const el = document.createElement("div");
  el.dataset.mediaId = id;
  el.dataset.mediaType = "ANIME";
  el.dataset.mediaTitle = title;
  document.body.appendChild(el);
  return el;
}

function press(el: HTMLElement, over: Partial<PointerEventInit> = {}): void {
  fireEvent.pointerDown(el, { pointerType: "touch", isPrimary: true, clientX: 10, clientY: 10, ...over });
}

function mount() {
  const viewer = signIn();
  const { queryClient } = renderWithProviders(<ActionHost />);
  // The test client collects on sight, and nothing observes a seeded list; advancing the hold would sweep it away.
  queryClient.setQueryDefaults(["mediaList"], { gcTime: Infinity });
  queryClient.setQueryData(["mediaList", "ANIME", viewer.id], LIST);
  return queryClient;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  saveListEntry.mockClear();
  deleteListEntry.mockClear();
  signOut();
  // React unmounts first, so a portal that removes its own node on unmount still finds it there.
  cleanup();
  document.body.innerHTML = "";
});

const hold = () => act(() => void vi.advanceTimersByTime(600));

/** A detection event as the store receives one: a fresh object, so every reference to it changes. */
function detectionEvent(): void {
  act(() => {
    useNowPlaying.setState({
      scrobble: {
        phase: "watching",
        reason: null,
        forceable: true,
        mediaId: 1,
        episode: 5,
        updateAtMs: null,
        armedAtMs: null,
        yieldingTo: null,
        asks: false,
      },
    });
  });
}

describe("ActionHost long press", () => {
  it("opens the sheet for the pressed card after the hold", () => {
    mount();
    const el = card();
    press(el);
    expect(screen.queryByRole("dialog")).toBeNull();
    hold();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Cowboy Bebop")).toBeInTheDocument();
  });

  it("offers the writes a cached entry makes possible", () => {
    mount();
    press(card());
    hold();
    expect(screen.getByRole("button", { name: "common.plusOne" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "actions.changeStatus" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "actions.remove" })).toBeInTheDocument();
  });

  it("writes the increment the entry's own progress implies", async () => {
    mount();
    press(card());
    hold();
    // Back to real time before the click: the optimistic patch awaits a cancellation the fake clock never delivers.
    vi.useRealTimers();
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("button", { name: "common.plusOne" }));
    await vi.waitFor(() =>
      expect(saveListEntry).toHaveBeenCalledWith(
        expect.objectContaining({ mediaId: 1, progress: 4 }),
      ),
    );
  });

  it("mutes a watched title's new episodes under the title the row shows", async () => {
    const qc = mount();
    const airing = entry({ progress: 3, media: media({ status: "RELEASING", title: { romaji: "Cowboy Bebop", english: null, native: null } }) });
    qc.setQueryData(["mediaList", "ANIME", 6421433], listResult([airing]));
    press(card());
    hold();
    vi.useRealTimers();
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("button", { name: "actions.muteAiring" }));
    await vi.waitFor(() => expect(setAiringMute).toHaveBeenCalledWith(1, "Cowboy Bebop", true));
    expect(useAiringMutes.getState().ids.has(1)).toBe(true);
    act(() => useAiringMutes.setState({ mutes: [], ids: new Set() }));
  });

  /** A status change says nothing about episodes, so the finale comes from the cached media. */
  it("fills the final episode when the sheet moves an entry to completed", async () => {
    const queryClient = mount();
    press(card());
    hold();
    vi.useRealTimers();
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("button", { name: "actions.changeStatus" }));
    fireEvent.click(screen.getByRole("button", { name: "status.ANIME.COMPLETED" }));
    await vi.waitFor(() =>
      expect(saveListEntry).toHaveBeenCalledWith(
        expect.objectContaining({ mediaId: 1, status: "COMPLETED", progress: 26 }),
      ),
    );
    // The seeded list has no Completed group; the optimistic patch must mint one rather than drop the entry.
    const cached = queryClient.getQueriesData<ListResult>({ queryKey: ["mediaList"] })[0][1];
    const moved = cached?.lists.flatMap((g) => g.entries).find((e) => e.mediaId === 1);
    expect(moved).toMatchObject({ status: "COMPLETED", progress: 26 });
  });

  it("is a scroll, not a press, once the finger moves past the slop", () => {
    mount();
    const el = card();
    press(el);
    fireEvent.pointerMove(window, { clientX: 10, clientY: 60 });
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a tap, not a press, when the finger lifts first", () => {
    mount();
    const el = card();
    press(el);
    fireEvent.pointerUp(window);
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves a mouse alone, so the right-click menu keeps its own path", () => {
    mount();
    press(card(), { pointerType: "mouse" });
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("never fires over a control that owns its own press", () => {
    mount();
    const el = card();
    const button = document.createElement("button");
    el.appendChild(button);
    press(button);
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stands down while another overlay is up", () => {
    mount();
    const overlay = document.createElement("div");
    overlay.setAttribute("data-overlay", "");
    document.body.appendChild(overlay);
    press(card());
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("swallows the tap that ends the press, or the card would open behind the sheet", () => {
    mount();
    const el = card();
    const onClick = vi.fn();
    el.addEventListener("click", onClick);
    press(el);
    hold();
    fireEvent.pointerUp(window);
    fireEvent.click(el);
    expect(onClick).not.toHaveBeenCalled();
  });

  /** The swallow is one tap and never reaches inside the sheet, or the first row tapped would do nothing. */
  it("lets the first row tapped after the press through", () => {
    const onRun = vi.fn();
    mount();
    const el = card();
    press(el);
    hold();
    fireEvent.pointerUp(window);
    const row = screen.getByRole("button", { name: "ctx.open" });
    row.addEventListener("click", onRun);
    fireEvent.click(row);
    expect(onRun).toHaveBeenCalled();
  });

  it("swallows the native menu Chromium raises on the same gesture", () => {
    mount();
    const el = card();
    const onContext = vi.fn();
    window.addEventListener("contextmenu", onContext);
    press(el);
    hold();
    fireEvent.contextMenu(el);
    window.removeEventListener("contextmenu", onContext);
    expect(onContext).not.toHaveBeenCalled();
  });
});

describe("ActionHost right click", () => {
  const right = (el: HTMLElement) => fireEvent.contextMenu(el, { clientX: 40, clientY: 40 });

  it("opens the menu on the card that was clicked", () => {
    mount();
    right(card());
    expect(screen.getByRole("menu", { name: "ctx.menuLabel" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "common.plusOne" })).toBeInTheDocument();
  });

  /** The one thing a rewrite here can quietly break: an editable field must keep the browser's own menu. */
  it("leaves the native menu to editable content", () => {
    mount();
    const field = document.createElement("textarea");
    document.body.appendChild(field);
    right(field);
    expect(screen.queryByRole("menu", { name: "ctx.menuLabel" })).toBeNull();
  });

  it("offers the app chrome on the background, where there is no card", () => {
    mount();
    const empty = document.createElement("div");
    document.body.appendChild(empty);
    right(empty);
    expect(screen.getByRole("menuitem", { name: "ctx.back" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "common.plusOne" })).toBeNull();
  });

  it("does not fire straight after a touch, where the press already answered", () => {
    mount();
    const el = card();
    press(el);
    right(el);
    expect(screen.queryByRole("menu", { name: "ctx.menuLabel" })).toBeNull();
  });
});

/** Detection events arrive from Rust at any moment, and they must not be able to undo a gesture in progress. */
describe("ActionHost against background detection events", () => {
  it("still fires a press that a detection event interrupted", () => {
    mount();
    press(card());
    detectionEvent();
    hold();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("still swallows the tap when a detection event lands between the press and the tap", () => {
    mount();
    const el = card();
    const onClick = vi.fn();
    el.addEventListener("click", onClick);
    press(el);
    hold();
    detectionEvent();
    fireEvent.pointerUp(window);
    fireEvent.click(el);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps suppressing the native menu after a detection event", () => {
    mount();
    const el = card();
    const onContext = vi.fn();
    window.addEventListener("contextmenu", onContext);
    press(el);
    detectionEvent();
    hold();
    fireEvent.contextMenu(el);
    window.removeEventListener("contextmenu", onContext);
    expect(onContext).not.toHaveBeenCalled();
  });
});

/** The editor seeds its fields once and sends `media.id` from its props, so re-targeting it writes to the wrong title. */
describe("ActionHost overlay exclusivity", () => {
  /** Through the mouse path only, so the touch suppression window cannot mask what is being tested. */
  function openEditorByRightClick(): void {
    fireEvent.contextMenu(card(), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
  }

  it("does not re-target an open editor from a right-click behind it", async () => {
    mount();
    openEditorByRightClick();
    // The editor's code loads with its first opening, so the dialog arrives a tick later.
    expect(await screen.findByRole("dialog", { name: "Cowboy Bebop" })).toBeInTheDocument();

    fireEvent.contextMenu(card("2", "Trigun"), { clientX: 60, clientY: 60 });
    expect(screen.getByRole("dialog", { name: "Cowboy Bebop" })).toBeInTheDocument();
  });

  it("does not open a menu over a dialog that owns the screen", async () => {
    mount();
    openEditorByRightClick();
    await screen.findByRole("dialog", { name: "Cowboy Bebop" });
    // Past the menu's own exit animation, or the retained leaving node answers instead of the one being asserted about.
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.queryByRole("menu", { name: "ctx.menuLabel" })).toBeNull();

    fireEvent.contextMenu(card("2", "Trigun"), { clientX: 60, clientY: 60 });
    expect(screen.queryByRole("menu", { name: "ctx.menuLabel" })).toBeNull();
  });

  it("keeps the editor on screen for its exit, then takes it away", async () => {
    mount();
    openEditorByRightClick();
    await screen.findByRole("dialog", { name: "Cowboy Bebop" });

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Cowboy Bebop" })).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.queryByRole("dialog", { name: "Cowboy Bebop" })).toBeNull();
  });
});

/** The editor's last steps wait for a pause, and closing is when they go out, while the host no longer has a target. */
describe("ActionHost editor closed before its steps went out", () => {
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function openEditor(el: HTMLElement): Promise<void> {
    fireEvent.contextMenu(el, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
    await screen.findByRole("spinbutton", { name: /common\.(progress|chapters)/ });
  }
  const step = () => fireEvent.click(screen.getByRole("button", { name: "detail.progressMore" }));

  it("saves a step the pause had already sent", async () => {
    mount();
    await openEditor(card());
    step();
    await pass(BURST_MS);
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(BURST_MS);
    expect(saveListEntry).toHaveBeenCalledTimes(1);
  });

  it("offers the custom lists, with the entry's own ticked", async () => {
    const qc = mount();
    const listed = { ...ENTRY, customLists: { Ghibli: true, Rewatch: false } };
    qc.setQueryData(["mediaList", "ANIME", 6421433], listResult([listed]));
    await openEditor(card());
    fireEvent.click(screen.getByRole("radio", { name: "entry.customLists" }));
    expect(screen.getByRole("checkbox", { name: "Ghibli" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Rewatch" }));
    await pass(BURST_MS);
    expect(saveListEntry).toHaveBeenCalledWith(expect.objectContaining({ mediaId: 1, customLists: ["Ghibli", "Rewatch"] }));
  });

  it("offers no custom lists for an entry whose own are unknown", async () => {
    const qc = mount();
    const unknown = { ...ENTRY, customLists: null };
    const other = entry({ id: 71, media: media({ id: 8 }), customLists: { Ghibli: true } });
    qc.setQueryData(["mediaList", "ANIME", 6421433], listResult([unknown, other]));
    await openEditor(card());
    expect(screen.queryByRole("radio", { name: "entry.customLists" })).toBeNull();
  });

  it("saves the steps of an editor closed at once", async () => {
    mount();
    await openEditor(card());
    step();
    step();
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(BURST_MS);
    expect(saveListEntry).toHaveBeenCalledTimes(1);
    expect(saveListEntry).toHaveBeenCalledWith(expect.objectContaining({ mediaId: 1, progress: 5 }));
  });

  it("saves a waiting step and a tag still being typed, when both are closed on", async () => {
    mount();
    await openEditor(card());
    step();
    fireEvent.change(screen.getByRole("combobox", { name: "tags.label" }), { target: { value: "cosy" } });
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(BURST_MS);
    expect(saveListEntry).toHaveBeenCalledWith(expect.objectContaining({ mediaId: 1, progress: 4 }));
    expect(saveListEntry).toHaveBeenCalledWith(expect.objectContaining({ mediaId: 1, notes: expect.stringContaining("cosy") }));
  });

  /** The write names its own list too, or a manga step would patch the anime list and get no receipt. */
  it("moves the manga list for a manga closed at once", async () => {
    const qc = mount();
    const manga = entry({ id: 70, progress: 3, media: media({ id: 9, type: "MANGA", episodes: null, chapters: 20 }) });
    qc.setQueryData(["mediaList", "MANGA", 6421433], listResult([manga]));
    await openEditor(card("9"));
    fireEvent.click(screen.getAllByRole("button", { name: "detail.progressMore" })[0]);
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(BURST_MS);
    expect(saveListEntry).toHaveBeenCalledWith(expect.objectContaining({ mediaId: 9, progress: 4 }));
    const list = qc.getQueryData<ListResult>(["mediaList", "MANGA", 6421433]);
    expect(list?.lists[0].entries[0].progress).toBe(4);
  });

  it("takes a removed manga off the manga list", async () => {
    const qc = mount();
    const manga = entry({ id: 70, media: media({ id: 9, type: "MANGA" }) });
    qc.setQueryData(["mediaList", "MANGA", 6421433], listResult([manga]));
    let land!: () => void;
    deleteListEntry.mockReturnValueOnce(new Promise((r) => (land = () => r({ queued: false, entry: null }))));
    fireEvent.contextMenu(card("9"), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole("menuitem", { name: "actions.remove" }));
    fireEvent.click(await screen.findByRole("button", { name: "common.remove" }));
    await pass(300);
    await act(async () => land());
    await pass(10);
    expect(qc.getQueryData<ListResult>(["mediaList", "MANGA", 6421433])?.lists[0].entries).toEqual([]);
  });

  /** A save after the removal would create the entry again, since AniList saves by title. */
  it("saves nothing once the title was removed from the editor", async () => {
    mount();
    await openEditor(card());
    step();
    fireEvent.click(screen.getByRole("button", { name: "common.remove" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "common.remove" }));
    await pass(BURST_MS * 2);
    expect(deleteListEntry).toHaveBeenCalledTimes(1);
    expect(saveListEntry).not.toHaveBeenCalled();
  });
});

/** A title added from its card is not in the cached list yet, and the card already shows it as listed. */
describe("a title added a moment ago", () => {
  afterEach(() => forgetTold(6421433, 2));
  const menu = async () => {
    fireEvent.contextMenu(card("2", "Trigun"), { clientX: 10, clientY: 10 });
    return screen.findByRole("menu");
  };

  it("is offered for adding until it is on the list", async () => {
    mount();
    expect(within(await menu()).getByText("actions.addToList")).toBeInTheDocument();
  });

  it("is not offered for adding a second time", async () => {
    mount();
    noteAdded(6421433, 2, { status: "PLANNING", progress: 0, score: 0 } as ListEntryStub);
    expect(within(await menu()).queryByText("actions.addToList")).toBeNull();
  });
});
