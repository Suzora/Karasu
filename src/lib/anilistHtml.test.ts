import { describe, expect, it } from "vitest";
import { parseAniListHtml } from "./anilistHtml";
import type { MdInline } from "./anilistMarkdown";
import { uncovered } from "@/test/markdown";

const OK = new Set([
  "text", "strong", "em", "strike", "code", "link", "mention", "spoiler", "chip", "br",
]);

function walk(nodes: MdInline[], visit: (n: MdInline) => void): void {
  for (const n of nodes) {
    visit(n);
    if ("children" in n && Array.isArray(n.children)) walk(n.children, visit);
  }
}

function types(nodes: MdInline[]): string[] {
  const out: string[] = [];
  walk(nodes, (n) => out.push(n.type));
  return out;
}

function textOf(nodes: MdInline[]): string {
  let s = "";
  walk(nodes, (n) => {
    if (n.type === "text") s += n.text;
  });
  return s;
}

describe("the five tags the old sanitizer allowed", () => {
  it("keeps bold and italic, collapsing the synonymous pairs", () => {
    // `<b>`/`<strong>` and `<i>`/`<em>` render identically, so one node each halves the cases downstream.
    expect(types(parseAniListHtml("<b>a</b>"))).toContain("strong");
    expect(types(parseAniListHtml("<strong>a</strong>"))).toContain("strong");
    expect(types(parseAniListHtml("<i>a</i>"))).toContain("em");
    expect(types(parseAniListHtml("<em>a</em>"))).toContain("em");
  });

  it("keeps line breaks in every spelling", () => {
    for (const src of ["<br>", "<br/>", "<br />", "<BR>"]) {
      expect(types(parseAniListHtml(src)), src).toContain("br");
    }
  });

  it("nests emphasis", () => {
    const nodes = parseAniListHtml("<b>bold <i>and italic</i></b>");
    expect(nodes[0].type).toBe("strong");
    expect(types(nodes)).toContain("em");
    expect(textOf(nodes)).toBe("bold and italic");
  });
});

describe("links", () => {
  const links = (html: string) => {
    const found: [string, string][] = [];
    walk(parseAniListHtml(html), (n) => n.type === "link" && found.push([n.href, textOf(n.children)]));
    return found;
  };

  it("keeps the target of a labelled link, however the attribute is quoted", () => {
    expect(links('See <a href="https://anilist.co/manga/36408/">Berserk: <i>The Prototype</i></a>.')).toEqual([["https://anilist.co/manga/36408/", "Berserk: The Prototype"]]);
    expect(links("<A class=x HREF='https://a.example/?a=1&amp;b=2'>one</A> <a href=https://b.example/>two</a>")).toEqual([
      ["https://a.example/?a=1&b=2", "one"],
      ["https://b.example/", "two"],
    ]);
    expect(links('<a title="a > b" href="https://a.example/">one</a>')).toEqual([["https://a.example/", "one"]]);
  });

  it("keeps the words alone where the target is refused, missing or not an href", () => {
    for (const tag of ['<a href="javascript:alert(1)">', "<a>", '<a data-href="https://a.example/">', '<a href="//a.example/">', '<abbr href="https://a.example/">']) {
      const html = `${tag}word</a> after`;
      expect(links(html), tag).toEqual([]);
      expect(textOf(parseAniListHtml(html)), tag).toBe("word after");
    }
  });

  it("works inside bold text and spoilers, ends at its own close, and holds no second link", () => {
    expect(links('<b><a href="https://a.example/">a</a> b</b> ~!<a href="https://c.example/">c</a>!~')).toEqual([["https://a.example/", "a"], ["https://c.example/", "c"]]);
    expect(links('<a href="https://a.example/">a <a href="https://b.example/">b</a> c</a> d')).toEqual([["https://a.example/", "a b"]]);
    expect(links('<a href="https://a.example/">never closed')).toEqual([["https://a.example/", "never closed"]]);
  });
});

describe("everything the old sanitizer dropped", () => {
  it("drops the tag and keeps the words", () => {
    expect(textOf(parseAniListHtml("<a href='#'>link</a>"))).toBe("link");
    expect(textOf(parseAniListHtml("<div class=x><span>text</span></div>"))).toBe("text");
  });

  it("drops an attribute-carrying allowed tag's attributes with no trace", () => {
    // The old regex sanitizer let `<b onmouseover=…>` through whole; here nothing carries attributes at all.
    const nodes = parseAniListHtml('<b onmouseover="alert(1)">hi</b>');
    expect(nodes[0].type).toBe("strong");
    expect(textOf(nodes)).toBe("hi");
    walk(nodes, (n) => {
      for (const key of Object.keys(n)) {
        expect(["type", "text", "children"]).toContain(key);
      }
    });
  });

  it("drops a script or style body entirely, contents included", () => {
    expect(textOf(parseAniListHtml("<script>alert(1)</script>hi"))).toBe("hi");
    expect(textOf(parseAniListHtml("<style>b{}</style>hi"))).toBe("hi");
    // The old sanitizer left `alert(1)` behind as visible text.
    expect(textOf(parseAniListHtml("<script>alert(1)</script>"))).toBe("");
  });

  it("drops comments, doctypes and images", () => {
    expect(textOf(parseAniListHtml("<!-- c -->text"))).toBe("text");
    expect(textOf(parseAniListHtml("<!DOCTYPE html>text"))).toBe("text");
    expect(textOf(parseAniListHtml("<img src=x onerror=alert(1)>"))).toBe("");
  });

  it("emits no node type outside the shared union", () => {
    for (const src of [
      '<b onmouseover=alert(1)>x</b>',
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "<svg/onload=alert(1)>",
      "<iframe src=javascript:alert(1)></iframe>",
      "<div\nunclosed",
      "~!spoiler!~",
      "&lt;script&gt;",
    ]) {
      walk(parseAniListHtml(src), (n) => {
        expect(OK.has(n.type), `${n.type} from ${src}`).toBe(true);
      });
    }
  });
});

describe("unbalanced markup", () => {
  it("keeps the words when a tag never closes", () => {
    const nodes = parseAniListHtml("<b>never closed");
    expect(nodes[0].type).toBe("strong");
    expect(textOf(nodes)).toBe("never closed");
  });

  it("drops a close tag that never opened", () => {
    expect(textOf(parseAniListHtml("</b>text"))).toBe("text");
    expect(types(parseAniListHtml("</b>text"))).not.toContain("strong");
  });

  it("unwinds crossed tags rather than leaking a frame", () => {
    // `<b><i>x</b>` is malformed and real. Closing the outer tag closes both.
    const nodes = parseAniListHtml("<b><i>x</b>y");
    expect(textOf(nodes)).toBe("xy");
    expect(types(nodes)).toContain("strong");
  });

  it("cannot overflow the stack, however deep the nesting", () => {
    // An explicit stack rather than recursion; kept under the length limit so truncation is not what passes it.
    const deep = "<b>".repeat(2000) + "x";
    expect(deep.length).toBeLessThan(8000);
    expect(() => parseAniListHtml(deep)).not.toThrow();
    expect(textOf(parseAniListHtml(deep))).toBe("x");
  });

  it("truncates past the limit rather than parsing an unbounded description", () => {
    const long = `${"a".repeat(8000)}TAIL`;
    expect(textOf(parseAniListHtml(long))).not.toContain("TAIL");
    expect(textOf(parseAniListHtml(long, 8100))).toContain("TAIL");
  });

  it("keeps a spoiler covered wherever the limit cuts it", () => {
    for (const src of ["open ~!SECRET <b>SECRET</b> SECRET!~ after", "open ~!{Ending} SECRET~ SECRET!!~ after"]) {
      for (let limit = 1; limit <= src.length; limit += 1) {
        expect(uncovered(parseAniListHtml(src, limit)), `${src} cut at ${limit}`).not.toMatch(/S|E|C/);
      }
    }
    expect(types(parseAniListHtml("open ~! words and more", 12))).not.toContain("spoiler");
  });

  it("terminates on pathological input", () => {
    const started = Date.now();
    for (const src of [
      "<".repeat(5000),
      "&".repeat(5000),
      "~!".repeat(2000),
      "<b>".repeat(2000) + "</b>".repeat(2000),
      "x".repeat(50_000),
      "&#".repeat(3000),
    ]) {
      expect(() => parseAniListHtml(src)).not.toThrow();
    }
    expect(Date.now() - started).toBeLessThan(4000);
  });
});

describe("entities", () => {
  it("decodes the named ones descriptions actually use", () => {
    // `&nbsp;` becomes a real U+00A0 rather than a space, because the author wants no break there.
    expect(textOf(parseAniListHtml("&amp;&lt;&gt;&quot;&nbsp;"))).toBe('&<>" ');
    expect(textOf(parseAniListHtml("a&mdash;b&hellip;"))).toBe("a—b…");
  });

  it("decodes numeric and hex forms", () => {
    expect(textOf(parseAniListHtml("&#65;&#x42;"))).toBe("AB");
  });

  it("leaves an unknown or malformed entity as literal text", () => {
    expect(textOf(parseAniListHtml("&notreal;"))).toBe("&notreal;");
    expect(textOf(parseAniListHtml("5 & 6"))).toBe("5 & 6");
  });

  it("refuses a surrogate or out-of-range code point", () => {
    // `String.fromCodePoint` would throw on the second and yield half a pair on the first, so both stay literal.
    expect(textOf(parseAniListHtml("&#xD800;"))).toBe("&#xD800;");
    expect(textOf(parseAniListHtml("&#1114112;"))).toBe("&#1114112;");
  });

  it("does not turn an escaped tag back into a tag", () => {
    // `&lt;script&gt;` stays text because entities decode after parsing rather than before.
    const nodes = parseAniListHtml("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(textOf(nodes)).toBe("<script>alert(1)</script>");
    expect(types(nodes)).toEqual(["text"]);
  });
});

describe("spoilers", () => {
  it("keeps the text behind a spoiler node instead of deleting it", () => {
    // The renderer keeps spoiler text out of the DOM until asked, so nothing is spoiled and nothing is lost.
    const nodes = parseAniListHtml("safe ~!he dies!~ safe");
    expect(types(nodes)).toContain("spoiler");
    expect(textOf(nodes)).toContain("he dies");
  });

  it("parses markup inside a spoiler", () => {
    expect(types(parseAniListHtml("~!<b>bold reveal</b>!~"))).toContain("strong");
  });

  it("takes a label off the hidden text, as the forum does", () => {
    const [, sp] = parseAniListHtml("safe ~!{Ending} he dies!~");
    expect(sp).toMatchObject({ type: "spoiler", label: "Ending" });
    expect(textOf([sp])).toBe("he dies");
  });

  it("leaves an unclosed spoiler marker as text", () => {
    expect(types(parseAniListHtml("~!never closed"))).not.toContain("spoiler");
  });
});
