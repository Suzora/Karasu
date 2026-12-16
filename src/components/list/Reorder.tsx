import { Component, type ReactNode } from "react";
import { MOTION, animate, packedDelay } from "@/lib/motion";
import { reordered } from "@/lib/reorder";

interface Props {
  /** The ids in the order they are drawn; a new array only when the list changed. */
  ids: readonly number[];
  columns: number;
  /** Whether a cover lifts on its way, which needs the room of a grid. */
  lift: boolean;
  grid: () => HTMLElement | null;
  children: ReactNode;
}

type Places = Map<number, DOMRect>;

/** The drawn cells with the id each one holds; a virtual row carries its index, and its children follow from that. */
function drawn({ ids, columns, grid }: Props): [number, HTMLElement][] {
  const out: [number, HTMLElement][] = [];
  for (const row of grid()?.children ?? []) {
    const start = Number((row as HTMLElement).dataset.index) * columns;
    [...row.children].forEach((cell, i) => {
      const id = ids[start + i];
      if (id !== undefined) out.push([id, cell as HTMLElement]);
    });
  }
  return out;
}

const onScreen = (box: DOMRect) => box.bottom > 0 && box.top < window.innerHeight;

/** Lets a sorted list glide into its new order; a class, since only `getSnapshotBeforeUpdate` sees the old places. */
export class Reorder extends Component<Props> {
  getSnapshotBeforeUpdate(before: Props): Places | null {
    if (before.columns !== this.props.columns || !reordered(before.ids, this.props.ids)) return null;
    return new Map(drawn(before).map(([id, el]) => [id, el.getBoundingClientRect()]));
  }

  componentDidUpdate(_: Props, __: unknown, places: Places | null) {
    if (!places) return;
    const cells = drawn(this.props)
      .map(([id, el]) => ({ el, from: places.get(id), to: el.getBoundingClientRect() }))
      .filter(({ from, to }) => onScreen(to) || (from && onScreen(from)));
    cells.forEach(({ el, from, to }, i) => {
      const options: KeyframeAnimationOptions = {
        duration: MOTION.reorder,
        delay: packedDelay(i, cells.length, MOTION.reorderStep, MOTION.reorderWindow),
        easing: "ease-in-out",
        fill: "backwards",
      };
      // A title from further down the list has no place to come from, so it appears where it belongs.
      if (!from) return void animate(el, [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], options);
      const x = from.left - to.left;
      const y = from.top - to.top;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
      const zIndex = Math.round(Math.hypot(x, y));
      const middle = this.props.lift ? { translate: `${x / 2}px ${y / 2 - 5}px`, scale: "1.05" } : { translate: `${x / 2}px ${y / 2}px`, scale: "1" };
      animate(el, [{ translate: `${x}px ${y}px`, scale: "1", zIndex }, { ...middle, zIndex, offset: 0.5 }, { translate: "0 0", scale: "1", zIndex }], options);
    });
  }

  render() {
    return this.props.children;
  }
}
