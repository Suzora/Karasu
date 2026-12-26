import { describe, expect, it } from "vitest";
import { fromEngineHtml, inAppScript, numbersSurvive, packFor, toEngineHtml } from "./translateDescription";
import { LANGUAGES } from "./languages";
import type { MdInline } from "./anilistMarkdown";

/** Every link and every word of an answer, in reading order, with what stands in a closed spoiler marked. */
function read(nodes: MdInline[] | null): string {
  if (!nodes) return "refused";
  const show = (n: MdInline): string => {
    if (n.type === "text") return n.text;
    if (!("children" in n)) return "";
    const inner = n.children.map(show).join("");
    return n.type === "link" ? `[${inner}](${n.href})` : n.type === "spoiler" ? `~!${inner}!~` : inner;
  };
  return nodes.map(show).join("");
}

const RAW = {
  ...(import.meta.glob("/packaging/bergamot/packs.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("/scripts/engine-check.mjs", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("/src/workers/translate.worker.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
};

describe("the engine's check", () => {
  it("translates with the settings the app's worker uses", () => {
    const settings = (path: string) => /const CONFIG = `([^`]+)`/.exec(RAW[path] ?? "")?.[1];
    expect(settings("/scripts/engine-check.mjs")).toMatch(/gemm-precision/);
    expect(settings("/scripts/engine-check.mjs")).toBe(settings("/src/workers/translate.worker.ts"));
  });
});

describe("packFor", () => {
  it("offers exactly the languages the list holds a pack for", () => {
    const held = new Set((JSON.parse(RAW["/packaging/bergamot/packs.json"]) as { files: { lang: string }[] }).files.map((f) => f.lang));
    const app = LANGUAGES.map((l) => l.code).filter((code) => packFor(code) === code);
    expect(app.sort()).toEqual([...held].sort());
  });

  it("takes the parent of a regional variant and offers nothing for English", () => {
    expect(packFor("de")).toBe("de");
    expect(packFor("es-419")).toBe("es");
    expect(packFor("fr-CA")).toBe("fr");
    expect(packFor("en")).toBeNull();
    // Their packs hold two vocabularies, which the engine's worker does not load yet.
    for (const code of ["ja", "ko", "zh-Hans", "zh-Hant"]) expect(packFor(code)).toBeNull();
  });
});

describe("toEngineHtml", () => {
  it("writes balanced HTML, escapes text and numbers the spoilers", () => {
    const { html, labels } = toEngineHtml('A <b>bold <i>word</b> &amp; <a href="x">link</a><br>\n~!He dies!~ ~!{Ending} She <i>wins</i>!~');
    expect(html).toBe('A <b>bold <i>word</i></b> &amp; link<br> <u id="s0">He dies</u> <u id="s1">She <i>wins</i></u>');
    expect(labels).toEqual([undefined, "Ending"]);
  });

  it("leaves a description without markup alone and an empty one empty", () => {
    expect(toEngineHtml("Plain text.").html).toBe("Plain text.");
    expect(toEngineHtml("").html).toBe("");
  });
});

describe("links and addresses", () => {
  it("numbers a labelled link and leaves its target out of the engine's hands", () => {
    const { html, links } = toEngineHtml('See <a href="https://anilist.co/manga/1/">the <b>prototype</b></a>. ~!<a href="https://a.example/">End</a>!~');
    expect(html).toBe('See <a id="l0">the <b>prototype</b></a>. <u id="s0"><a id="l1">End</a></u>');
    expect(links).toEqual([{ value: "https://anilist.co/manga/1/", spoiler: null }, { value: "https://a.example/", spoiler: 0 }]);
  });

  it("puts a stand-in where a bare address was, with or without its scheme, and none where there is no address", () => {
    const kept = (text: string) => toEngineHtml(text).addresses.map((a) => a.value);
    expect(toEngineHtml("See anilist.co/character/4899, then (https://a.example/x_(y)?b=1&amp;c=2).").html).toBe("See url1.com, then (url2.com).");
    expect(kept("See anilist.co/character/4899, then (https://a.example/x_(y)?b=1&amp;c=2).")).toEqual(["anilist.co/character/4899", "https://a.example/x_(y)?b=1&c=2"]);
    expect(kept("www.example.de! Mail info@example.com; shop.example.app/a/b… [Oda](https://anilist.co/staff/96881)")).toEqual(["www.example.de", "info@example.com", "shop.example.app/a/b", "https://anilist.co/staff/96881"]);
    expect(kept("The end.It was 3.5 vs. 4.0, e.g. C.C. and/or Dr.Stone etc... No.6 .hack//SIGN Re:Zero 1/2 Fate/stay night")).toEqual([]);
  });

  it("brings every target and address back from the original, whatever order the sentence took", () => {
    const source = toEngineHtml('<a href="https://a.example/?x=1&amp;y=2">First</a> and <a href="https://b.example/">second</a>: anilist.co/character/4899 or https://c.example/.');
    expect(read(fromEngineHtml('<a id="l1">Zweites</a> und <a id="l0">erstes</a>: url2.com oder url1.com.', source))).toBe(
      "[Zweites](https://b.example/) und [erstes](https://a.example/?x=1&y=2): https://c.example/ oder anilist.co/character/4899.",
    );
  });

  it("keeps an address that labels its own link, inside a spoiler too", () => {
    const source = toEngineHtml('~!See <a href="https://a.example/1234">https://a.example/1234</a>!~');
    expect(read(fromEngineHtml('<u id="s0">Siehe <a id="l0">url1.com</a></u>', source))).toBe("~!Siehe [https://a.example/1234](https://a.example/1234)!~");
  });

  it("keeps a link the engine split on its longest piece, and leaves the others as words", () => {
    // The engine's own answer for the Haruhi description, shortened.
    const source = toEngineHtml('It was reordered into <a href="https://anilist.co/anime/4382/">a 28-episode series in 2009.</a>');
    expect(read(fromEngineHtml('Sie wurde <a id="l0">2009</a> in <a id="l0">eine 28-Episoden-Serie</a> umbestellt<a id="l0">.</a>', source))).toBe(
      "Sie wurde 2009 in [eine 28-Episoden-Serie](https://anilist.co/anime/4382/) umbestellt.",
    );
  });

  it("refuses an answer that lost, emptied or invented a link or moved a piece of it out of its spoiler", () => {
    const one = toEngineHtml('A <a href="https://a.example/">link</a>.');
    for (const answer of ["Ein Link.", 'Ein <a id="l0"></a>Link.', 'Ein <a id="l0"> </a>Link.', '<a id="l7">Link</a>', '<a id="l0">a</a> <a id="l1">b</a>'])
      expect(read(fromEngineHtml(answer, one)), answer).toBe("refused");
    const hidden = toEngineHtml('~!He dies: <a href="https://a.example/">proof</a>!~ ok');
    expect(read(fromEngineHtml('<u id="s0">Er stirbt:</u> <a id="l0">Beweis</a> ok', hidden))).toBe("refused");
    expect(read(fromEngineHtml('<u id="s0">Er stirbt: <a id="l0">der Beweis</a></u> <a id="l0">ok</a>', hidden))).toBe("refused");
  });

  it("refuses an answer that lost, doubled or moved an address, and takes a capital letter", () => {
    const one = toEngineHtml("anilist.co/character/4899 is his page. ~!He dies!~");
    const end = ' <u id="s0">Er stirbt</u>';
    expect(read(fromEngineHtml(`Url1.com ist seine Seite.${end}`, one))).toBe("anilist.co/character/4899 ist seine Seite. ~!Er stirbt!~");
    for (const answer of [`Das ist seine Seite.${end}`, `url1.com ist url1.com.${end}`, `url2.com ist seine Seite.${end}`, `url 1.com ist seine Seite.${end}`, 'Seine Seite. <u id="s0">Er stirbt url1.com</u>'])
      expect(read(fromEngineHtml(answer, one)), answer).toBe("refused");
  });
});

const spoilers = (...labels: (string | undefined)[]) => ({ html: "", labels, links: [], addresses: [] });

describe("fromEngineHtml", () => {
  it("puts a spoiler back as a spoiler with its label, never as open text", () => {
    const nodes = fromEngineHtml('Vorher <u id="s0">Er stirbt</u> <u id="s1">Anna <i>gewinnt</i></u>', spoilers(undefined, "Ending"));
    expect(nodes).toEqual([
      { type: "text", text: "Vorher " },
      { type: "spoiler", children: [{ type: "text", text: "Er stirbt" }] },
      { type: "text", text: " " },
      { type: "spoiler", label: "Ending", children: [{ type: "text", text: "Anna " }, { type: "em", children: [{ type: "text", text: "gewinnt" }] }] },
    ]);
  });

  it("refuses an answer whose spoiler went missing, was split or swapped places", () => {
    expect(fromEngineHtml("Er stirbt", spoilers(undefined))).toBeNull();
    expect(fromEngineHtml('<u id="s0">Er</u> <u id="s0">stirbt</u>', spoilers(undefined))).toBeNull();
    expect(fromEngineHtml('<u id="s1">a</u> <u id="s0">b</u>', spoilers(undefined, undefined))).toBeNull();
    expect(fromEngineHtml('<u id="s0">Er stirbt', spoilers(undefined))).toBeNull();
  });

  it("keeps no element the engine might invent", () => {
    expect(fromEngineHtml('<img src=x onerror="a()">Text', spoilers())).toEqual([{ type: "text", text: "Text" }]);
  });
});

describe("numbersSurvive", () => {
  it("accepts other separators and refuses a damaged number", () => {
    expect(numbersSurvive("Bounty: 300,000,000 in 2023", "Kopfgeld: 300.000.000 im Jahr 2023")).toBe(true);
    expect(numbersSurvive("Bounty: 300,000,000", "Kopfgeld: 300.000")).toBe(false);
    expect(numbersSurvive("500,000,000 and 400,000,000", "500,000,000, 500,000,000 y 400.000.000")).toBe(false);
  });

  it("says nothing about a number in an address, and still sees a wrong one beside it", () => {
    const source = toEngineHtml("Bounty 300,000,000, see anilist.co/character/4899 or https://a.example/12345.").html;
    expect(numbersSurvive(source, "Kopfgeld 300.000.000, siehe url1.com oder url2.com.")).toBe(true);
    expect(numbersSurvive(source, "Kopfgeld 300.000, siehe url1.com oder url2.com.")).toBe(false);
  });

  it("takes a year of the Thai calendar for the same year, in Thai alone", () => {
    expect(numbersSurvive("Won an award in 2016, 1,200 pages.", "ได้รับรางวัลในปี 2559 1,200 หน้า", "th")).toBe(true);
    expect(numbersSurvive("Won an award in 2016.", "ได้รับรางวัลในปี 2560", "th")).toBe(false);
    expect(numbersSurvive("Won an award in 2016.", "Gewann 2559 einen Preis.", "de")).toBe(false);
  });

  it("takes a century written as its hundreds, as Finnish and the Scandinavian languages do, and no other one", () => {
    expect(numbersSurvive("At the end of the 20th century, in 1998.", "1900-luvun lopulla, vuonna 1998.", "fi")).toBe(true);
    expect(numbersSurvive("In nineteenth-century London.", "I 1800-talets London.", "sv")).toBe(true);
    expect(numbersSurvive("At the end of the 20th century.", "2000-luvun lopulla.", "fi")).toBe(false);
    expect(numbersSurvive("In the 19th century.", "Im 19. Jahrhundert.", "de")).toBe(true);
  });

  it("does not mind small numbers, which a translation may spell out", () => {
    expect(numbersSurvive("Volumes 1-5 and 16 chapters", "Bände 1 bis 5 und sechzehn Kapitel")).toBe(true);
  });
});

describe("inAppScript", () => {
  it("writes Serbian in Karasu's own script, foreign names and the stand-ins included", () => {
    expect(inAppScript("sr", '<u id="s0">Његош и Џон</u> воле ЊУЈОРК, Оццулт Ресеарцх, url1.com')).toBe('<u id="s0">Njegoš i Džon</u> vole NJUJORK, Occult Research, url1.com');
  });

  it("leaves every other language alone", () => {
    expect(inAppScript("ru", "Привет, мир")).toBe("Привет, мир");
  });
});
