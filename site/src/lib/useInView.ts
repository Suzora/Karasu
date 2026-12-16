import { useEffect, useState, type RefObject } from "react";

/** True from the first time `share` of the element is on screen; true at once where nothing can observe it. */
export function useInView(ref: RefObject<HTMLElement | null>, share = 0.2): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!("IntersectionObserver" in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: share });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, share, seen]);
  return seen;
}
