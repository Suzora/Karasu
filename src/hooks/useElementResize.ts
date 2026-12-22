import { useEffect, useRef, type RefObject } from "react";

/** Reports an element's box now and on every resize, also when a later render is the one that draws the element. */
export function useElementResize(ref: RefObject<HTMLElement | null>, onSize: (width: number, height: number) => void): void {
  const held = useRef<{ el: HTMLElement; observer: ResizeObserver } | null>(null);
  // Deliberately no dependency array: a ref tells nobody when its element arrives, and an unchanged one costs a compare.
  useEffect(() => {
    const el = ref.current;
    if (el === (held.current?.el ?? null)) return;
    held.current?.observer.disconnect();
    held.current = null;
    if (!el) return;
    // Seeded from the current box, so the first paint after the element appears is already right.
    onSize(el.clientWidth, el.clientHeight);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) onSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    held.current = { el, observer };
  });
  useEffect(
    () => () => {
      held.current?.observer.disconnect();
      held.current = null;
    },
    [],
  );
}
