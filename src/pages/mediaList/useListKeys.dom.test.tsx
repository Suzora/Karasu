import { useRef, useState } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaListEntry } from "@/api/types";
import type { ShownStack } from "@/lib/stacks";
import { entry, media } from "@/test/fixtures";
import { useListKeys } from "./useListKeys";

/** A stack sorts by one member and shows another, and the keys must act on the one its card shows. */

const single = entry({ id: 1, mediaId: 1, media: media({ id: 1 }) });
const front = entry({ id: 2, mediaId: 2, media: media({ id: 2 }) });
const lead = entry({ id: 3, mediaId: 3, media: media({ id: 3 }) });
const shown: ShownStack<MediaListEntry> = { stack: { id: "s", members: [2, 3] }, members: [front, lead] };
const memberStack = new Map([[2, shown], [3, shown]]);

const acts = { complete: vi.fn(), startEdit: vi.fn(), startRemove: vi.fn(), plusOne: vi.fn(), openStack: vi.fn() };

function List({ start }: { start: number | null }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(start);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set<number>());
  useListKeys({
    scrollRef, searchRef, busy: false, nav: [single, lead], sizes: null, columns: 2, focus, setFocus,
    selectMode, setSelectMode, setSelected, toggleSelect: () => {}, exitSelect: () => {}, memberStack, ...acts,
  });
  return <div ref={scrollRef}><output>{[...selected].join()}</output></div>;
}

const press = (init: { key: string; ctrlKey?: boolean; shiftKey?: boolean }, start: number | null = 1) => {
  render(<MemoryRouter><List start={start} /></MemoryRouter>);
  act(() => void fireEvent.keyDown(window, init));
};

beforeEach(() => vi.clearAllMocks());

describe("the list's keys on a stack", () => {
  it.each([
    ["c", acts.complete],
    ["e", acts.startEdit],
    ["Delete", acts.startRemove],
    [" ", acts.plusOne],
  ])("acts on the title the card shows for %j", (key, handler) => {
    press({ key });
    expect(handler).toHaveBeenCalledExactlyOnceWith(front);
  });

  it("selects the shown title of a stack with Ctrl+A", () => {
    press({ key: "a", ctrlKey: true });
    expect(screen.getByRole("status")).toHaveTextContent(/^1,2$/);
  });

  it("selects the shown title of a stack the selection is extended onto", () => {
    press({ key: "ArrowRight", shiftKey: true }, 0);
    expect(screen.getByRole("status")).toHaveTextContent(/^2$/);
  });

  it("leaves a title outside a stack as itself", () => {
    press({ key: "c" }, 0);
    expect(acts.complete).toHaveBeenCalledExactlyOnceWith(single);
  });
});
