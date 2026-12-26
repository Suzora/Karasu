import { describe, expect, it } from "vitest";
import { fromEngineHtml, inAppScript, numbersSurvive, packFor, toEngineHtml, vocabularies } from "./translateDescription";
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

const FILES = (JSON.parse(RAW["/packaging/bergamot/packs.json"]) as { files: { lang: string; kind: string }[] }).files;

describe("the engine's check", () => {
  it("translates with the settings the app's worker uses", () => {
    const settings = (path: string) => /const CONFIG = `([^`]+)`/.exec(RAW[path] ?? "")?.[1];
    expect(settings("/scripts/engine-check.mjs")).toMatch(/gemm-precision/);
    expect(settings("/scripts/engine-check.mjs")).toBe(settings("/src/workers/translate.worker.ts"));
  });
});

describe("packFor", () => {
  it("offers exactly the languages the list holds a pack for", () => {
    const held = new Set(FILES.map((f) => f.lang));
    const app = LANGUAGES.map((l) => l.code).filter((code) => packFor(code) === code);
    expect(app.sort()).toEqual([...held].sort());
  });

  it("takes the parent of a regional variant and offers nothing for English", () => {
    expect(packFor("de")).toBe("de");
    expect(packFor("es-419")).toBe("es");
    expect(packFor("fr-CA")).toBe("fr");
    expect(packFor("zh-Hant")).toBe("zh-Hant");
    expect(packFor("en")).toBeNull();
  });

  it("asks for every vocabulary the list holds, the English one first", () => {
    for (const lang of new Set(FILES.map((f) => f.lang)))
      expect(vocabularies(lang), lang).toEqual(FILES.filter((f) => f.lang === lang && f.kind.endsWith("vocab")).map((f) => f.kind));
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
    expect(read(fromEngineHtml('<a id="l1">Zweites</a> und <a id="l0">erstes</a>: url2.com oder url1.com.', source, "de"))).toBe(
      "[Zweites](https://b.example/) und [erstes](https://a.example/?x=1&y=2): https://c.example/ oder anilist.co/character/4899.",
    );
  });

  it("keeps an address that labels its own link, inside a spoiler too", () => {
    const source = toEngineHtml('~!See <a href="https://a.example/1234">https://a.example/1234</a>!~');
    expect(read(fromEngineHtml('<u id="s0">Siehe <a id="l0">url1.com</a></u>', source, "de"))).toBe("~!Siehe [https://a.example/1234](https://a.example/1234)!~");
  });

  it("keeps a link the engine split on its longest piece, and leaves the others as words", () => {
    // The engine's own answer for the Haruhi description, shortened.
    const source = toEngineHtml('It was reordered into <a href="https://anilist.co/anime/4382/">a 28-episode series in 2009.</a>');
    expect(read(fromEngineHtml('Sie wurde <a id="l0">2009</a> in <a id="l0">eine 28-Episoden-Serie</a> umbestellt<a id="l0">.</a>', source, "de"))).toBe(
      "Sie wurde 2009 in [eine 28-Episoden-Serie](https://anilist.co/anime/4382/) umbestellt.",
    );
  });

  it("refuses an answer that lost, emptied or invented a link or moved a piece of it out of its spoiler", () => {
    const one = toEngineHtml('A <a href="https://a.example/">link</a>.');
    for (const answer of ["Ein Link.", 'Ein <a id="l0"></a>Link.', 'Ein <a id="l0"> </a>Link.', '<a id="l7">Link</a>', '<a id="l0">a</a> <a id="l1">b</a>'])
      expect(read(fromEngineHtml(answer, one, "de")), answer).toBe("refused");
    const hidden = toEngineHtml('~!He dies: <a href="https://a.example/">proof</a>!~ ok');
    expect(read(fromEngineHtml('<u id="s0">Er stirbt:</u> <a id="l0">Beweis</a> ok', hidden, "de"))).toBe("refused");
    expect(read(fromEngineHtml('<u id="s0">Er stirbt: <a id="l0">der Beweis</a></u> <a id="l0">ok</a>', hidden, "de"))).toBe("refused");
  });

  it("refuses an answer that lost, doubled or moved an address, and takes a capital letter", () => {
    const one = toEngineHtml("anilist.co/character/4899 is his page. ~!He dies!~");
    const end = ' <u id="s0">Er stirbt</u>';
    expect(read(fromEngineHtml(`Url1.com ist seine Seite.${end}`, one, "de"))).toBe("anilist.co/character/4899 ist seine Seite. ~!Er stirbt!~");
    for (const answer of [`Das ist seine Seite.${end}`, `url1.com ist url1.com.${end}`, `url2.com ist seine Seite.${end}`, `url 1.com ist seine Seite.${end}`, 'Seine Seite. <u id="s0">Er stirbt url1.com</u>'])
      expect(read(fromEngineHtml(answer, one, "de")), answer).toBe("refused");
  });
});

/** What the engine really answers in a language without spaces, where a whole clause gets one word's tag. */
describe("a language written without spaces", () => {
  const SPOILER = "In the end the hero ~!kills his own brother!~ to save the village.";

  it("never shows a spoiler the engine left outside its tag", () => {
    const source = toEngineHtml(SPOILER, "ja");
    for (const lang of ["ja", "th", "zh-Hans", "zh-Hant"])
      expect(read(fromEngineHtml('<u id="s0">最後に英雄は</u>村を救うために兄弟を殺す。', source, lang)), lang).toBe("refused");
    expect(read(fromEngineHtml('결국 영웅은 마을을 구하기 위해 <u id="s0">자신의 형제를 죽입니다.</u>', source, "ko"))).toBe("결국 영웅은 마을을 구하기 위해 ~!자신의 형제를 죽입니다.!~");
  });

  it("refuses a spoiler that came back without a word, in every language", () => {
    const source = toEngineHtml(SPOILER);
    for (const answer of ['<u id="s0"></u>結局、主人公は村を救うために自分の兄弟を殺す。', '最终,英雄为了拯救村庄<u id="s0">,</u>杀死了自己的兄弟。', 'Er tötet <u id="s0"> </u>seinen Bruder.'])
      expect(read(fromEngineHtml(answer, source, "de")), answer).toBe("refused");
  });

  it("carries a labelled link as an address and gives it back under its own label", () => {
    const text = '- <a href="https://anilist.co/a/1/">Chapter <i>83</i></a> was omitted, see https://b.example/.';
    const source = toEngineHtml(text, "ja");
    expect(source.html).toBe("- url1.com was omitted, see url2.com.");
    const nodes = fromEngineHtml("- url1.com は除外されました。url2.comを参照。", source, "ja");
    expect(read(nodes)).toBe("- [Chapter 83](https://anilist.co/a/1/) は除外されました。https://b.example/を参照。");
    expect(read(fromEngineHtml("- 除外されました。url2.comを参照。", source, "ja"))).toBe("refused");
    const chinese = toEngineHtml(text, "zh-Hans");
    expect(read(fromEngineHtml("- 由于作者的请求，省略了K1.com，见K2.com。", chinese, "zh-Hans"))).toBe("- 由于作者的请求，省略了[Chapter 83](https://anilist.co/a/1/)，见https://b.example/。");
    expect(read(fromEngineHtml("- url1.com ถูกละเว้น ดู url2.com", toEngineHtml(text, "th"), "th"))).toBe("- [Chapter 83](https://anilist.co/a/1/) ถูกละเว้น ดู https://b.example/");
    expect(toEngineHtml(text, "ko").html).toBe('- <a id="l0">Chapter <i>83</i></a> was omitted, see url1.com.');
  });
});

const spoilers = (...labels: (string | undefined)[]) => ({ html: "", labels, links: [], addresses: [] });

describe("fromEngineHtml", () => {
  it("puts a spoiler back as a spoiler with its label, never as open text", () => {
    const nodes = fromEngineHtml('Vorher <u id="s0">Er stirbt</u> <u id="s1">Anna <i>gewinnt</i></u>', spoilers(undefined, "Ending"), "de");
    expect(nodes).toEqual([
      { type: "text", text: "Vorher " },
      { type: "spoiler", children: [{ type: "text", text: "Er stirbt" }] },
      { type: "text", text: " " },
      { type: "spoiler", label: "Ending", children: [{ type: "text", text: "Anna " }, { type: "em", children: [{ type: "text", text: "gewinnt" }] }] },
    ]);
  });

  it("refuses an answer whose spoiler went missing, was split or swapped places", () => {
    expect(fromEngineHtml("Er stirbt", spoilers(undefined), "de")).toBeNull();
    expect(fromEngineHtml('<u id="s0">Er</u> <u id="s0">stirbt</u>', spoilers(undefined), "de")).toBeNull();
    expect(fromEngineHtml('<u id="s1">a</u> <u id="s0">b</u>', spoilers(undefined, undefined), "de")).toBeNull();
    expect(fromEngineHtml('<u id="s0">Er stirbt', spoilers(undefined), "de")).toBeNull();
  });

  it("keeps no element the engine might invent", () => {
    expect(fromEngineHtml('<img src=x onerror="a()">Text', spoilers(), "de")).toEqual([{ type: "text", text: "Text" }]);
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

  it("reads a number counted in ten thousands or written in characters, and still sees a wrong one", () => {
    const right: [string, string, string][] = [
      ["ja", "An army of 10,000 soldiers marched north.", "1万人の兵士が北へ行進した。"],
      ["ko", "The city has 100,000 inhabitants.", "이 도시에는 10만 명의 주민이 살고 있다."],
      ["zh-Hans", "For 1,000 years the kingdom slept.", "一千年来,这个王国沉睡着。"],
      ["zh-Hant", "The city has 100,000 inhabitants.", "這座城市有十萬名居民。"],
      ["ja", "The bounty is 3,000,000 gold.", "賞金は300万ゴールドです。"],
      ["ja", "It has sold 80 million copies since 2005.", "2005年から8000万部売れました。"],
      ["ja", "He owes 12,345 yen.", "彼は1万2345円の借金を抱えている。"],
      ["zh-Hans", "For 2,000 years the kingdom slept.", "两千年来，王国沉睡着。"],
      ["zh-Hant", "An army of 20,000 soldiers marched north.", "一支由兩萬名士兵的軍隊向北行進。"],
      ["zh-Hans", "More than 200,000 readers voted.", "20多万读者投票。"],
      ["zh-Hans", "In 1998, 12,500 people came.", "一九九八年,有1.25万人来了。"],
    ];
    for (const [lang, original, answer] of right) expect(numbersSurvive(original, answer, lang), answer).toBe(true);
    expect(numbersSurvive("The bounty is 3,000,000 gold.", "獎金為三千枚黃金。", "zh-Hant")).toBe(false);
    expect(numbersSurvive("She has lived for 8000 years.", "她已經活了八百年。", "zh-Hant")).toBe(false);
    expect(numbersSurvive("On July 5, 2025.", "2024年7月5日。", "ja")).toBe(false);
    expect(numbersSurvive("10,000 soldiers", "1万 Soldaten", "de")).toBe(false);
  });

  it("does not mind small numbers, which a translation may spell out", () => {
    expect(numbersSurvive("Volumes 1-5 and 16 chapters", "Bände 1 bis 5 und sechzehn Kapitel")).toBe(true);
  });
});

describe("inAppScript", () => {
  it("writes Serbian in Karasu's own script, foreign names and the stand-ins included", () => {
    expect(inAppScript("sr", '<u id="s0">Његош и Џон</u> воле ЊУЈОРК, Оццулт Ресеарцх, url1.com')).toBe('<u id="s0">Njegoš i Džon</u> vole NJUJORK, Occult Research, url1.com');
  });

  it("gives Chinese its wide punctuation, and leaves numbers, tags and foreign words as they are", () => {
    expect(inAppScript("zh-Hans", '他的名字叫古茨,黑剑侠!<br>(来源:Yen Press) <u id="s0">真的?</u>')).toBe('他的名字叫古茨，黑剑侠！<br>（来源：Yen Press） <u id="s0">真的？</u>');
    expect(inAppScript("zh-Hant", "在8,000年後,url1.com(Re:Zero, 12:30) &amp; 完")).toBe("在8,000年後，url1.com(Re:Zero, 12:30) &amp; 完");
  });

  it("leaves every other language alone", () => {
    expect(inAppScript("ru", "Привет, мир")).toBe("Привет, мир");
    expect(inAppScript("ja", "本当?(出典:X)")).toBe("本当?(出典:X)");
  });
});
