import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTheme } from "@/stores/theme";
import { type MediaListEntry } from "@/api/types";
import { useColumnCount } from "@/hooks/useColumnCount";
import { useScrollMemory, type PlaceReader } from "@/hooks/useScrollMemory";
import { offsetInRows, placeInRows, rowOfPlace } from "@/lib/scrollMemory";
import { useDeal } from "@/hooks/useDeal";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { cn } from "@/lib/utils";
import { Reorder } from "./Reorder";

/** The cards of the rows that are drawn, in order. */
const cards = (grid: HTMLElement) => [...grid.children].flatMap((row) => [...row.children]) as HTMLElement[];

/** Virtualized rows chunked by hand; `rowGap` is padding, since each row is its own grid and `gap-y` does nothing. */
export function VirtualGrid({
  items,
  scrollRef,
  gridClassName,
  rowGap,
  estimateRowHeight,
  renderItem,
  focusIndex,
  onColumns,
  dealAs = null,
}: {
  items: MediaListEntry[];
  scrollRef: RefObject<HTMLDivElement | null>;
  gridClassName: string;
  rowGap: number;
  estimateRowHeight: number;
  renderItem: (entry: MediaListEntry, index: number) => ReactNode;
  /** Position of the roving keyboard focus in `items`, if it is on screen. */
  focusIndex?: number | null;
  onColumns?: (columns: number) => void;
  /** The list these cards belong to, dealt from a pile the first time it shows; nothing without it. */
  dealAs?: string | null;
}) {
  const phone = usePhoneShell();
  const gridRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  // Keep the `coverCols` watch; it re-flows the tracks without resizing the probe, so the ResizeObserver cannot see it.
  const coverCols = useTheme((s) => s.coverCols);
  const columns = useColumnCount(probeRef, coverCols);
  const rowCount = Math.ceil(items.length / columns);

  // Every card in a list is one height, so the first row drawn stands in for the rows not drawn yet, as on Back.
  const typical = useRef<number | null>(null);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => typical.current ?? estimateRowHeight,
    overscan: 4,
  });

  // The entry at the top plus how far into its row, not a pixel offset: rows above it are estimates again on return.
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const place = useMemo<PlaceReader>(
    () => ({
      read: (el) => placeInRows(el.scrollTop, virtualizer.getVirtualItemForOffset(el.scrollTop), columnsRef.current),
      offset: (saved, el) => {
        const { row, into } = rowOfPlace(saved, columnsRef.current);
        const start = virtualizer.getOffsetForIndex(row, "start")?.[0];
        if (start === undefined) return null;
        const size = virtualizer.measurementsCache[row]?.size ?? estimateRowHeight;
        return offsetInRows(start, size, into, el.scrollHeight - el.clientHeight);
      },
    }),
    [virtualizer, estimateRowHeight],
  );
  useScrollMemory(scrollRef, "list", place);

  const measureRow = useCallback(
    (el: HTMLDivElement | null) => {
      virtualizer.measureElement(el);
      if (!el || typical.current !== null) return;
      const height = el.getBoundingClientRect().height;
      if (height <= 0) return;
      typical.current = height;
      virtualizer.measure();
    },
    [virtualizer],
  );

  // A different column count changes the card's size, so the cache and the stand-in are dropped and the rows read again.
  useLayoutEffect(() => {
    typical.current = null;
    virtualizer.measure();
    virtualizer.elementsCache.forEach((el) => measureRow(el as HTMLDivElement));
  }, [columns, virtualizer, measureRow]);

  // Arrow keys need the measured count to know what down means, so it is reported up rather than recomputed.
  useEffect(() => onColumns?.(columns), [columns, onColumns]);

  // A scrolled-out virtual row is not mounted, so moving the focus there would otherwise land on nothing.
  useEffect(() => {
    if (focusIndex == null) return;
    virtualizer.scrollToIndex(Math.floor(focusIndex / columns), {
      align: "auto",
    });
  }, [focusIndex, columns, virtualizer]);

  useDeal(gridRef, phone ? null : dealAs, columns > 1, cards);
  const ids = useMemo(() => items.map((entry) => entry.mediaId), [items]);

  return (
    <Reorder ids={ids} columns={columns} lift={!phone && columns > 1} grid={() => gridRef.current}>
      <div ref={probeRef} className={cn(gridClassName, "h-0")} aria-hidden>
        <div />
      </div>
      <div
        ref={gridRef}
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => (
          <div
            key={row.key}
            data-index={row.index}
            ref={measureRow}
            className={cn(gridClassName, "absolute left-0 top-0 w-full")}
            style={{
              transform: `translateY(${row.start}px)`,
              paddingBottom: rowGap,
            }}
          >
            {items
              .slice(row.index * columns, row.index * columns + columns)
              .map((entry, i) => renderItem(entry, row.index * columns + i))}
          </div>
        ))}
      </div>
    </Reorder>
  );
}
