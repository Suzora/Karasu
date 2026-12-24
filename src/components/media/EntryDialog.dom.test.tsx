import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut, useLocalProfile } from "@/test/render";
import EntryDialog, { type EditableEntry, type EditableMedia } from "./EntryDialog";
import { PresenceIf } from "@/components/ui/presence";
import { checkA11y } from "@/test/a11y";
import { BURST_MS } from "@/lib/writeBurst";

const media: EditableMedia = {
  id: 42,
  type: "ANIME",
  title: { romaji: "Sparks of Tomorrow", english: null, native: null },
  episodes: 13,
};

const watching: EditableEntry = { status: "CURRENT", progress: 3, score: 0, repeat: 0, notes: null };

const open = (over: Partial<Parameters<typeof EntryDialog>[0]> = {}) => {
  const onWrite = vi.fn();
  const props = { media, entry: watching, onWrite, onClose: vi.fn(), ...over };
  const view = renderWithProviders(<EntryDialog {...props} />);
  return { ...view, onWrite: props.onWrite as ReturnType<typeof vi.fn> };
};

const user = () => userEvent.setup({ delay: null });

beforeEach(() => signIn());
afterEach(() => {
  cleanup();
  signOut();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Every control saves as it is touched, so each test reads the one write a press or a leave makes. */
describe("EntryDialog", () => {
  it("is one dialog named for the title, with no Save button to forget", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Sparks of Tomorrow" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.save" })).toBeNull();
  });

  it("writes a status press at once, with the totals completing implies", async () => {
    const { onWrite } = open();
    await user().click(screen.getByRole("button", { name: "status.ANIME.COMPLETED" }));
    expect(onWrite).toHaveBeenCalledWith({ status: "COMPLETED", progress: 13 });
  });

  /** Steps wait for a pause and go out as one write, the count they ended on. */
  it("writes a run of progress steps once, after the pause", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { onWrite } = open();
    const u = user();
    await u.click(screen.getByRole("button", { name: "detail.progressMore" }));
    await u.click(screen.getByRole("button", { name: "detail.progressMore" }));
    expect(screen.getByRole("spinbutton", { name: "common.progress" })).toHaveValue(5);
    expect(onWrite).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(BURST_MS));
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenLastCalledWith({ progress: 5 });
  });

  it("takes a pending step along with the next write", async () => {
    const { onWrite } = open();
    const u = user();
    await u.click(screen.getByRole("button", { name: "detail.progressMore" }));
    await u.click(screen.getByRole("button", { name: "7" }));
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenLastCalledWith({ progress: 4, score: 7 });
  });

  it("writes a score from the flat bar", async () => {
    const { onWrite } = open();
    await user().click(screen.getByRole("button", { name: "7" }));
    expect(onWrite).toHaveBeenLastCalledWith({ score: 7 });
  });

  /** A note typed a letter at a time is written once, when the field is left, not on every key. */
  it("writes the notes once the field is left", async () => {
    const u = user();
    const { onWrite } = open();
    await u.type(screen.getByRole("textbox", { name: "entry.notes" }), "great op");
    expect(onWrite).not.toHaveBeenCalled();
    await u.tab();
    expect(onWrite).toHaveBeenCalledWith({ notes: "great op" });
  });

  /** AniList serves notes to everyone, and a local list reaches it only through a merge, so each mode says its own. */
  it("says who can read the notes, for an account and for a local list", () => {
    open();
    expect(screen.getByPlaceholderText("entry.notesPlaceholder")).toBeInTheDocument();
    cleanup();
    signOut();
    useLocalProfile();
    open();
    expect(screen.getByPlaceholderText("entry.notesPlaceholderLocal")).toBeInTheDocument();
  });

  /** The menu host hands over a frozen entry, so what the dialog wrote last is the only thing to compare with. */
  it("writes a tag, a note and a rewatch count put back to where they started", async () => {
    const u = user();
    const { onWrite } = open();
    await u.type(screen.getByRole("combobox", { name: "tags.label" }), "cosy{Enter}");
    expect(onWrite).toHaveBeenLastCalledWith({ notes: "[[karasu:tags]]cosy[[/karasu:tags]]" });
    await u.click(screen.getByRole("button", { name: /tags\.remove/ }));
    expect(onWrite).toHaveBeenLastCalledWith({ notes: "" });

    const field = screen.getByRole("textbox", { name: "entry.notes" });
    await u.type(field, "great op");
    await u.tab();
    expect(onWrite).toHaveBeenLastCalledWith({ notes: "great op" });
    await u.clear(field);
    await u.tab();
    expect(onWrite).toHaveBeenLastCalledWith({ notes: "" });

    await u.click(screen.getByRole("button", { name: "entry.addRepeat" }));
    expect(onWrite).toHaveBeenLastCalledWith({ repeat: 1 });
    await u.clear(screen.getByRole("spinbutton", { name: "entry.rewatches" }));
    await u.tab();
    expect(onWrite).toHaveBeenLastCalledWith({ repeat: 0 });
    expect(onWrite).toHaveBeenCalledTimes(6);
  });

  /** An Undo moves the entry, not what was written, so the next edit is measured against the entry again. */
  it("measures a note against the entry again after a change made outside", async () => {
    const u = user();
    const { onWrite, rerender } = open();
    const field = screen.getByRole("textbox", { name: "entry.notes" });
    const show = (notes: string | null) =>
      rerender(<EntryDialog media={media} entry={{ ...watching, notes }} onWrite={onWrite as (patch: object) => void} onClose={vi.fn()} />);
    await u.type(field, "great op");
    await u.tab();
    show("great op");
    show(null);
    onWrite.mockClear();
    await u.click(field);
    await u.tab();
    expect(onWrite).toHaveBeenCalledWith({ notes: "great op" });
  });

  /** Closing takes the field away without a blur, on the desktop's dialog and the phone's sheet alike. */
  it.each([
    ["the dialog", false],
    ["the phone's sheet", true],
  ])("writes what is still being typed when Escape closes %s, and nothing twice", async (_name, phone) => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: phone,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList);
    for (const [role, name, text, patch] of [
      ["textbox", "entry.notes", "great op", { notes: "great op" }],
      ["spinbutton", "entry.rewatches", "2", { repeat: 2 }],
      ["combobox", "tags.label", "cosy", { notes: "[[karasu:tags]]cosy[[/karasu:tags]]" }],
    ] as const) {
      const u = user();
      const onWrite = vi.fn();
      const Host = () => {
        const [shown, setShown] = useState(true);
        return (
          <PresenceIf when={shown}>
            {(leaving) => (
              <EntryDialog leaving={leaving} media={media} entry={watching} onWrite={(p) => onWrite(p)} onClose={() => setShown(false)} />
            )}
          </PresenceIf>
        );
      };
      renderWithProviders(<Host />);
      await u.type(await screen.findByRole(role, { name }), text);
      await u.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      // First, since it runs the closed dialog's last effects, and those write what was still being typed.
      cleanup();
      expect(onWrite.mock.calls).toEqual([[patch]]);
    }
  });

  /** A route change takes the editor down without asking it to close. */
  it("writes a note still being typed when the editor is taken away", async () => {
    const { onWrite, unmount } = open();
    await user().type(screen.getByRole("textbox", { name: "entry.notes" }), "great op");
    unmount();
    expect(onWrite.mock.calls).toEqual([[{ notes: "great op" }]]);
  });

  it("does not send an undone note again on the way out", async () => {
    const u = user();
    const { onWrite, rerender, unmount } = open();
    const show = (notes: string | null) =>
      rerender(<EntryDialog media={media} entry={{ ...watching, notes }} onWrite={onWrite as (patch: object) => void} onClose={vi.fn()} />);
    await u.type(screen.getByRole("textbox", { name: "entry.notes" }), "great op");
    await u.tab();
    show("great op");
    show(null);
    unmount();
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("writes nothing on the way out when nothing was typed", () => {
    const { onWrite, unmount } = open({ entry: { ...watching, notes: "  kept as it is \n" } });
    unmount();
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("writes a date and the privacy flag from the dates tab", async () => {
    const u = user();
    const { onWrite } = open();
    await u.click(screen.getByRole("radio", { name: "entry.tabDates" }));
    await u.click(screen.getByRole("switch", { name: "entry.private" }));
    expect(onWrite).toHaveBeenLastCalledWith({ private: true });
    await u.type(screen.getByLabelText("entry.startDate"), "2026-03-01");
    await u.tab();
    expect(onWrite).toHaveBeenLastCalledWith({ startedAt: { year: 2026, month: 3, day: 1 } });
  });

  /** Every digit reports a date of its own, and saves sent that close together can reach AniList out of order. */
  describe("a date being typed", () => {
    const finished = { ...watching, completedAt: { year: 2026, month: 12, day: 24 } };
    const typeDigits = async (over = finished) => {
      const opened = open({ entry: over });
      await user().click(screen.getByRole("radio", { name: "entry.tabDates" }));
      const field = screen.getByLabelText("entry.finishDate");
      // "12", then "01": the first digit of the day leaves the field without a date for a moment.
      for (const value of ["2026-01-24", "2026-12-24", "", "2026-12-01"]) fireEvent.change(field, { target: { value } });
      return { ...opened, field };
    };
    const typed = { completedAt: { year: 2026, month: 12, day: 1 } };

    it("is saved once, when the field is left", async () => {
      const { onWrite, field } = await typeDigits();
      expect(onWrite).not.toHaveBeenCalled();
      expect(field).toHaveValue("2026-12-01");
      fireEvent.blur(field);
      expect(onWrite).toHaveBeenCalledExactlyOnceWith(typed);
    });

    it("is saved when the dialog closes on it", async () => {
      const { onWrite, unmount } = await typeDigits();
      unmount();
      expect(onWrite).toHaveBeenCalledExactlyOnceWith(typed);
    });

    it("is not saved when it ends where it began", async () => {
      const { onWrite, field } = await typeDigits();
      fireEvent.change(field, { target: { value: "2026-12-24" } });
      fireEvent.blur(field);
      expect(onWrite).not.toHaveBeenCalled();
    });

    /** A half-typed date reads as empty, which only the engine's `badInput` tells apart from an emptied field. */
    describe("left empty", () => {
      const half = (field: HTMLElement, badInput: boolean) => {
        Object.defineProperty(field, "validity", { configurable: true, value: { badInput } });
        fireEvent.change(field, { target: { value: "" } });
      };

      it("keeps the saved date when it is half typed", async () => {
        const { onWrite, field } = await typeDigits();
        half(field, true);
        fireEvent.blur(field);
        expect(onWrite).not.toHaveBeenCalled();
        expect(field).toHaveValue("2026-12-24");
      });

      it("keeps it as well when the dialog closes on the half", async () => {
        const { onWrite, unmount, field } = await typeDigits();
        half(field, true);
        unmount();
        expect(onWrite).not.toHaveBeenCalled();
      });

      it("clears the date when nothing stands in the field any more", async () => {
        const { onWrite, field } = await typeDigits();
        half(field, true);
        Object.defineProperty(field, "validity", { configurable: true, value: { badInput: false } });
        fireEvent.blur(field);
        expect(onWrite).toHaveBeenCalledExactlyOnceWith({ completedAt: { year: null, month: null, day: null } });
      });
    });

    it("sends only the clearing when the button is pressed on a typed date", async () => {
      const { onWrite, field } = await typeDigits();
      field.focus();
      await user().click(screen.getByRole("button", { name: "entry.clearDate" }));
      fireEvent.blur(field);
      expect(onWrite).toHaveBeenCalledExactlyOnceWith({ completedAt: { year: null, month: null, day: null } });
    });

    it("clears at once through its button", async () => {
      const { onWrite } = open({ entry: finished });
      await user().click(screen.getByRole("radio", { name: "entry.tabDates" }));
      await user().click(screen.getByRole("button", { name: "entry.clearDate" }));
      expect(onWrite).toHaveBeenCalledExactlyOnceWith({ completedAt: { year: null, month: null, day: null } });
    });
  });

  /** Hidden and custom lists are AniList's alone, so a local profile is never offered them. */
  it("offers the hidden flag and the lists tab to an AniList account only", async () => {
    signOut();
    useLocalProfile();
    open({ customListNames: ["Ghibli"] });
    await user().click(screen.getByRole("radio", { name: "entry.tabDates" }));
    expect(screen.queryByRole("switch", { name: "entry.hidden" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "entry.customLists" })).toBeNull();
  });

  /** The write replaces the whole membership, so a toggle sends every list the entry stays on. */
  it("sends the whole membership when one list is toggled", async () => {
    const u = user();
    const { onWrite } = open({
      entry: { ...watching, customLists: { Ghibli: true, Airing: false } },
      customListNames: ["Ghibli", "Airing"],
    });
    await u.click(screen.getByRole("radio", { name: "entry.customLists" }));
    await u.click(screen.getByRole("checkbox", { name: "Airing" }));
    expect(onWrite).toHaveBeenLastCalledWith({ customLists: ["Ghibli", "Airing"] });
  });

  /** A title off the list offers only how to add it, and once added the dialog stays open as the editor. */
  it("adds a title with the pressed status, then edits it in place", async () => {
    const u = user();
    const onAdd = vi.fn();
    const { onWrite } = open({ entry: null, onAdd });
    expect(screen.queryByRole("button", { name: "detail.progressMore" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "status.ANIME.CURRENT" }));
    expect(onAdd).toHaveBeenCalledWith("CURRENT");
    await u.click(await screen.findByRole("button", { name: "detail.progressMore" }));
    await waitFor(() => expect(onWrite).toHaveBeenLastCalledWith({ progress: 1 }), { timeout: BURST_MS * 2 });
  });

  it("follows a change made outside, such as an Undo", () => {
    const { rerender } = open();
    expect(screen.getByRole("spinbutton", { name: "common.progress" })).toHaveValue(3);
    rerender(<EntryDialog media={media} entry={{ ...watching, progress: 2 }} onWrite={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("spinbutton", { name: "common.progress" })).toHaveValue(2);
  });

  /** A removal asks through the confirm every other removal uses, and nothing is removed until it is answered. */
  it("removes only through the shared confirm, which passes axe over the editor", async () => {
    const u = user();
    const onDelete = vi.fn();
    const { baseElement } = open({ onDelete });
    await u.click(screen.getByRole("button", { name: "common.remove" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(onDelete).not.toHaveBeenCalled();
    expect(await checkA11y(baseElement)).toHaveNoViolations();
    await u.click(within(confirm).getByRole("button", { name: "common.remove" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  /** The host saves by title, so a step sent after the removal would create the entry again. */
  it("drops a step still waiting when the title is removed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const u = user();
    const onDelete = vi.fn();
    const { onWrite, unmount } = open({ onDelete });
    await u.click(screen.getByRole("button", { name: "detail.progressMore" }));
    await u.click(screen.getByRole("button", { name: "common.remove" }));
    await u.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "common.remove" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(BURST_MS * 2));
    expect(onWrite).not.toHaveBeenCalled();
  });

  /** The list's copy changes when an earlier save is answered, and that answer knows nothing of the taps since. */
  it("keeps steps still waiting when the entry changes under them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const u = user();
    const { onWrite, rerender } = open();
    const more = () => u.click(screen.getByRole("button", { name: "detail.progressMore" }));
    await more();
    await act(() => vi.advanceTimersByTimeAsync(BURST_MS));
    await more();
    rerender(
      <EntryDialog media={media} entry={{ ...watching, progress: 4, score: 6 }} onWrite={onWrite as (patch: object) => void} onClose={vi.fn()} />,
    );
    expect(screen.getByRole("spinbutton", { name: "common.progress" })).toHaveValue(5);
    expect(screen.getByRole("button", { name: "6" })).toHaveAttribute("aria-pressed", "true");
    await more();
    await act(() => vi.advanceTimersByTimeAsync(BURST_MS));
    expect(onWrite).toHaveBeenLastCalledWith({ progress: 6 });
  });
});
