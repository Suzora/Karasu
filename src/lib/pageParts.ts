/** The parts of a page that may glide in on their own; past this many they would read as noise. */
const ENOUGH = 8;
const MOST = 26;
/** An element whose inside belongs together. */
const WHOLE = new Set(["P", "H1", "H2", "H3", "A", "BUTTON", "IMG", "SVG", "svg", "INPUT", "SELECT", "TABLE", "LABEL", "UL", "ARTICLE"]);

/** Cards being dealt have a way of their own, and so has everything around them. */
const OWN_WAY = "[data-dealt]";

interface Part {
  el: HTMLElement;
  box: DOMRect;
}

function visible(el: Element, frame: DOMRect): Part[] {
  const out: Part[] = [];
  for (const child of el.children) {
    if (!(child instanceof HTMLElement)) continue;
    const box = child.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    if (box.bottom <= frame.top || box.top >= frame.bottom || box.right <= frame.left || box.left >= frame.right) continue;
    out.push({ el: child, box });
  }
  return out;
}

/** The blocks a page is made of, in reading order: the largest is split into its children until there are enough. */
export function pageParts(root: HTMLElement, keep?: Element | null): HTMLElement[] {
  const frame = root.getBoundingClientRect();
  let parts = visible(root, frame);
  const settled = new Set<HTMLElement>();
  while (parts.length < ENOUGH) {
    const next = parts
      .filter((p) => !settled.has(p.el) && !WHOLE.has(p.el.tagName))
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0];
    if (!next) break;
    const inside = visible(next.el, frame);
    if (inside.length === 0 || parts.length - 1 + inside.length > MOST) settled.add(next.el);
    else parts = [...parts.filter((p) => p !== next), ...inside];
  }
  return parts
    .filter((p) => !p.el.matches(OWN_WAY) && !p.el.closest(OWN_WAY) && !p.el.querySelector(OWN_WAY))
    .filter((p) => !keep || !(p.el.contains(keep) || keep.contains(p.el)))
    .sort((a, b) => Math.round(a.box.top / 24) - Math.round(b.box.top / 24) || a.box.left - b.box.left)
    .map((p) => p.el);
}
