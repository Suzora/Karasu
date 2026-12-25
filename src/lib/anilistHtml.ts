import { attrOf, cutAtLimit, safeHref, spoilerLabel, type MdInline } from "./anilistMarkdown";
import { ENTITY_RE, decodeEntity } from "./htmlEntities";

/** AniList descriptions are HTML, not markdown; parsed to `MdInline` nodes so no `__html` string ever exists. */

/** Matched at an explicit index through `at`; never advanced by `lastIndex`. */
const RE = {
  /** `script` and `style` lose their contents too, not just their tags. */
  dropWhole: /<\s*(script|style)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/iy,
  dropDangling: /<\s*(?:script|style)\b[\s\S]*$/iy,
  open: /<\s*(b|strong|i|em)\b[^>]*>/iy,
  close: /<\s*\/\s*(b|strong|i|em|a)\s*>/iy,
  /** Its attributes by quoted pairs, since a title may hold a `>`. */
  anchor: /<\s*a(\s(?:"[^"]*"|'[^']*'|[^>"'])*)>/iy,
  br: /<\s*br\s*\/?\s*>/iy,
  anyTag: /<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->|<![^>]*>/y,
  dangling: /<\/?[a-zA-Z][^>]*$/y,
  /** AniList's spoiler markup, which descriptions use for plot reveals. */
  spoiler: /~!([\s\S]*?)!~/y,
};

/** Which node a tag stands for. `b`/`strong` and `i`/`em` collapse. */
function nodeFor(tag: string): "strong" | "em" | "link" {
  const t = tag.toLowerCase();
  if (t === "a") return "link";
  return t === "b" || t === "strong" ? "strong" : "em";
}

function at(re: RegExp, src: string, i: number): RegExpExecArray | null {
  re.lastIndex = i;
  return re.exec(src);
}

type Frame = Extract<MdInline, { type: "strong" | "em" | "link" }>;

/** Parses a description on an explicit stack; every branch advances by match length, never by `lastIndex`. */
export function parseAniListHtml(html: string, limit = 8000): MdInline[] {
  const src = typeof html === "string" ? cutAtLimit(html, limit) : "";
  const root: MdInline[] = [];
  const stack: Frame[] = [];
  let buf = "";

  const out = () => (stack.length ? stack[stack.length - 1].children : root);
  const flush = () => {
    if (buf) {
      out().push({ type: "text", text: buf });
      buf = "";
    }
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];

    if (c === "<") {
      const drop = at(RE.dropWhole, src, i) ?? at(RE.dropDangling, src, i);
      if (drop) {
        i += drop[0].length;
        continue;
      }
      const br = at(RE.br, src, i);
      if (br) {
        flush();
        out().push({ type: "br" });
        i += br[0].length;
        continue;
      }
      const open = at(RE.open, src, i);
      if (open) {
        flush();
        stack.push({ type: nodeFor(open[1]), children: [] } as Frame);
        i += open[0].length;
        continue;
      }
      const anchor = at(RE.anchor, src, i);
      const href = anchor && safeHref(attrOf(anchor[1], "href") ?? "");
      // A refused target, or a link inside a link, falls through and leaves its words.
      if (anchor && href && !stack.some((f) => f.type === "link")) {
        flush();
        stack.push({ type: "link", href, children: [] });
        i += anchor[0].length;
        continue;
      }
      const close = at(RE.close, src, i);
      if (close) {
        const want = nodeFor(close[1]);
        // A stray close with nothing matching open is dropped rather than unwinding a frame it never opened.
        const depth = stack.findIndex((f) => f.type === want);
        if (depth !== -1) {
          flush();
          // Unwind to it, so `<b><i>x</b>` closes both rather than leaking.
          while (stack.length > depth) {
            const frame = stack.pop()!;
            out().push(frame);
          }
        }
        i += close[0].length;
        continue;
      }
      // Every other tag, comment and doctype: gone, contents kept.
      const tag = at(RE.anyTag, src, i) ?? at(RE.dangling, src, i);
      if (tag) {
        i += tag[0].length;
        continue;
      }
    }

    if (c === "~") {
      const sp = at(RE.spoiler, src, i);
      if (sp) {
        flush();
        // Click-to-reveal rather than deletion: the renderer keeps spoiler text out of the DOM until asked.
        const { label, rest } = spoilerLabel(sp[1]);
        const children = parseAniListHtml(rest, limit);
        out().push(label ? { type: "spoiler", label, children } : { type: "spoiler", children });
        i += sp[0].length;
        continue;
      }
    }

    if (c === "&") {
      // The decoder is shared with the markdown parser so descriptions and bios never disagree about `&amp;`.
      const ent = at(ENTITY_RE, src, i);
      if (ent) {
        const decoded = decodeEntity(ent[1]);
        if (decoded !== null) {
          buf += decoded;
          i += ent[0].length;
          continue;
        }
      }
    }

    buf += c;
    i += 1;
  }

  flush();
  // Anything still open keeps its children: an unbalanced description loses its emphasis, not its words.
  while (stack.length) {
    const frame = stack.pop()!;
    out().push(frame);
  }
  return root;
}
