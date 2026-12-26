import { parseAniListHtml } from "./anilistHtml";
import { trimBareUrl, type MdInline } from "./anilistMarkdown";

/** The languages with a pack in this build; a regional variant uses its parent's. */
const PACKS = new Set(
  "bg cs da de el es et fi fil fr hi hr hu id it ja ko lt lv ms nb nl pl pt ro ru sk sl sr sv th tr uk vi zh-Hans zh-Hant".split(" "),
);
/** The packs with a vocabulary of their own beside the English one; the others share one. */
const TWO_VOCABULARIES = new Set(["ja", "ko", "zh-Hans", "zh-Hant"]);
/** Written without spaces, where the engine gives a whole clause the tag of one word in it. */
const UNSPACED = new Set(["ja", "th", "zh-Hans", "zh-Hant"]);
/** Where a labelled link is therefore carried as an address; the Thai pack was never measured with that. */
const LINKS_AS_ADDRESSES = new Set(["ja", "zh-Hans", "zh-Hant"]);

/** The pack an app language translates into, or null where there is none, English above all. */
export function packFor(language: string): string | null {
  return [language, language.split("-")[0]].find((code) => PACKS.has(code)) ?? null;
}

/** The kinds of a pack's vocabulary files, in the order the engine takes them. */
export const vocabularies = (lang: string) => (TWO_VOCABULARIES.has(lang) ? ["vocab", "target-vocab"] : ["vocab"]);

/** The smallest module that uses SIMD, which the engine is built with. */
const SIMD_MODULE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** Whether this WebView can run the engine; validating is allowed where the page's policy forbids compiling. */
export const engineRuns = () => typeof WebAssembly === "object" && WebAssembly.validate(SIMD_MODULE);

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What an address may hold after its host; brackets only in pairs, so the one around a sentence stays outside. */
const REST = String.raw`(?:[^\s<>()[\]"“”…]|\([^\s<>()[\]"“”…]*\))*`;
/** A bare address: with a scheme or `www.`, or a host with a path, or one that ends in a common top-level domain. */
const ADDRESS = new RegExp(
  String.raw`(?:https?:\/\/|www\.)${REST}|(?:[\w.+-]+@)?(?:[A-Za-z0-9-]+\.)+(?:[a-z]{2,24}\/${REST}|(?:com|net|org|co|jp|tv|io|info|moe)\b)`,
  "g",
);
/** What the engine reads in an address's place: a name its pack carries over whole, and Chinese has a word for "url". */
const standIn = (lang: string, number: number) => `${lang.startsWith("zh-") ? "K" : "url"}${number}.com`;
const STAND_IN = /\b(?:url|k)(\d+)\.com\b/gi;

/** A link's target or a bare address, and the spoiler it stands in; the engine never sees it. */
interface Kept {
  value: string;
  spoiler: number | null;
  /** The words of a link that is carried as an address, in the original's language. */
  label?: MdInline[];
}

export interface EngineText {
  html: string;
  /** The author's own label of each spoiler, by its number; it is never translated. */
  labels: (string | undefined)[];
  links: Kept[];
  addresses: Kept[];
}

/** The description as clean HTML for the engine, which refuses unbalanced tags; what must survive it is numbered. */
export function toEngineHtml(description: string, lang = ""): EngineText {
  const labels: EngineText["labels"] = [];
  const links: Kept[] = [];
  const addresses: Kept[] = [];
  const words = (text: string, spoiler: number | null): string => {
    let out = "";
    let end = 0;
    for (const match of text.matchAll(ADDRESS)) {
      const value = trimBareUrl(match[0]);
      out += escapeHtml(text.slice(end, match.index)) + standIn(lang, addresses.push({ value, spoiler }));
      end = match.index + value.length;
    }
    return out + escapeHtml(text.slice(end));
  };
  const write = (nodes: MdInline[], spoiler: number | null): string =>
    nodes
      .map((n) => {
        switch (n.type) {
          case "text":
            return words(n.text.replace(/\s+/g, " "), spoiler);
          case "br":
            return "<br>";
          case "strong":
            return `<b>${write(n.children, spoiler)}</b>`;
          case "em":
            return `<i>${write(n.children, spoiler)}</i>`;
          case "link": {
            if (LINKS_AS_ADDRESSES.has(lang) && wordsIn(n.children) > 0) return standIn(lang, addresses.push({ value: n.href, spoiler, label: n.children }));
            const id = links.push({ value: n.href, spoiler }) - 1;
            return `<a id="l${id}">${write(n.children, spoiler)}</a>`;
          }
          case "spoiler": {
            const id = labels.push(n.label) - 1;
            return `<u id="s${id}">${write(n.children, id)}</u>`;
          }
          default:
            return "children" in n ? write(n.children, spoiler) : "";
        }
      })
      .join("");
  return { html: write(parseAniListHtml(description), null), labels, links, addresses };
}

/** The engine's answer as nodes, or null when a spoiler, a link or an address is missing, split, doubled or moved. */
export function fromEngineHtml(html: string, { labels, links, addresses }: Omit<EngineText, "html">, lang: string): MdInline[] | null {
  // There the tag may stand around the wrong clause, and hidden words would show openly.
  if (labels.length > 0 && UNSPACED.has(lang)) return null;
  const opened = [...html.matchAll(/<u id="s(\d+)">/g)].map((m) => Number(m[1]));
  const closed = html.match(/<\/u>/g)?.length ?? 0;
  const whole = opened.length === labels.length && closed === labels.length && opened.every((id, i) => id === i);
  if (!whole) return null;
  // Back into AniList's own markup before parsing, because the parser drops an unknown tag and keeps its words.
  const marked = html
    .replace(/<u id="s(\d+)">/g, (_, id: string) => (labels[Number(id)] ? `~!{${labels[Number(id)]}} ` : "~!"))
    .replace(/<\/u>/g, "!~")
    .replace(/<a id="l(\d+)">/g, '<a href="/l$1">');
  const nodes = parseAniListHtml(marked, 32_000);
  const found = collect(nodes);
  const pieces = links.map((_, id) => found.links.filter((piece) => piece.id === id).sort((a, b) => b.size - a.size));
  // Every piece has to stand in the link's own spoiler, or words of a hidden label would show openly.
  const linksBack = found.links.every(({ id, spoiler }) => links[id]?.spoiler === spoiler) && pieces.every(([longest]) => longest?.size > 0);
  const addressesBack =
    found.addresses.length === addresses.length && addresses.every((a, id) => found.addresses.some((b) => b.id === id && b.spoiler === a.spoiler));
  if (found.spoilers !== labels.length || found.emptySpoiler || !linksBack || !addressesBack) return null;
  // The engine splits a long label around a word it moved; its longest piece stays the link, the rest are words.
  const kept = new Set<MdInline>(pieces.map(([longest]) => longest.node));
  const address = ({ value, label }: Kept): MdInline => (label ? { type: "link", href: value, children: label } : { type: "text", text: value });
  /** Every target and address by its number from the original, never from the answer. */
  const restore = (from: MdInline[]): MdInline[] =>
    from.flatMap((n): MdInline | MdInline[] => {
      if (n.type === "text") return n.text.split(STAND_IN).flatMap((part, i) => (i % 2 ? address(addresses[Number(part) - 1]) : part ? { type: "text", text: part } : []));
      if (!("children" in n)) return n;
      const children = restore(n.children);
      if (n.type !== "link") return { ...n, children };
      return kept.has(n) ? { ...n, href: links[linkId(n.href)].value, children } : children;
    });
  return restore(nodes);
}

/** The number of a link in the answer, whose href is `/l<number>` until its own target is back. */
const linkId = (href: string) => Number(href.slice(2));

interface Found {
  spoilers: number;
  /** One without a letter or a digit, whose words then stand outside it. */
  emptySpoiler: boolean;
  links: { id: number; spoiler: number | null; node: MdInline; size: number }[];
  addresses: { id: number; spoiler: number | null }[];
}

/** The links, addresses and spoilers of the answer, each with the spoiler it stands in. */
function collect(nodes: MdInline[], found: Found = { spoilers: 0, emptySpoiler: false, links: [], addresses: [] }, spoiler: number | null = null): Found {
  for (const n of nodes) {
    if (n.type === "text") for (const [, number] of n.text.matchAll(STAND_IN)) found.addresses.push({ id: Number(number) - 1, spoiler });
    if (n.type === "spoiler") found.emptySpoiler ||= !/[\p{L}\p{N}]/u.test(textIn(n.children));
    if (n.type === "link") found.links.push({ id: linkId(n.href), spoiler, node: n, size: wordsIn(n.children) });
    if ("children" in n) collect(n.children, found, n.type === "spoiler" ? found.spoilers++ : spoiler);
  }
  return found;
}

const textIn = (nodes: MdInline[]): string => nodes.map((n) => (n.type === "text" ? n.text : "children" in n ? textIn(n.children) : "")).join("");
const wordsIn = (nodes: MdInline[]): number => textIn(nodes).trim().length;

/** A number of four digits or more, with whatever separates its groups in either language. */
const NUMBER = /\d+(?:[.,'’\u00a0\u202f]\d+)*/g;

/** A century of the original, whose hundreds some languages write in its place: the 20th is Finnish "1900-luku". */
const CENTURY = /\b(\d{1,2})(?:st|nd|rd|th)[\s-]+centur|\b(seven|eigh|nine)teenth[\s-]+centur|\b(twentieth)[\s-]+centur/gi;
const CENTURY_WORDS: Record<string, number> = { seven: 17, eigh: 18, nine: 19, twentieth: 20 };

function centuries(html: string): string[] {
  return [...html.matchAll(CENTURY)].map(([, digits, teen, word]) => {
    const nth = digits ? Number(digits) : CENTURY_WORDS[(teen ?? word).toLowerCase()];
    return String((nth - 1) * 100);
  });
}

/** What the Thai calendar counts ahead of ours. */
const THAI_ERA = 543;

/** The languages that count in ten thousands, their digits and what each further character multiplies by. */
const EAST_ASIAN = new Set(["ja", "ko", "zh-Hans", "zh-Hant"]);
const HAN_DIGITS = "〇一二三四五六七八九";
/** What Chinese puts inside a number: "two" as a count, and 20多万 for more than 200,000. */
const plainHan = (text: string) => text.replace(/[两兩]/g, "二").replace(/多(?=[百千万萬億亿])/g, "");
const MULTIPLIERS: Record<string, number> = { 十: 10, 百: 100, 千: 1e3, 천: 1e3, 万: 1e4, 萬: 1e4, 만: 1e4, 億: 1e8, 亿: 1e8, 억: 1e8 };
/** A number with such a character in it: 300万, 1万2345, 一千, 十万 or 一九九八; the Korean ones count only after a digit. */
const SPELLED = /(?:\d[\d,]*(?:\.\d+)?[十百千万萬億亿천만억]|[〇一二三四五六七八九十百千万萬億亿])(?:\d[\d,]*(?:\.\d+)?|[〇一二三四五六七八九十百千万萬億亿]|(?<=\d)[천만억])*/g;

/** What such a number amounts to. */
function valueOf(spelled: string): string {
  let [total, part, digits] = [0, 0, 0];
  for (const [piece] of spelled.matchAll(/\d[\d,]*(?:\.\d+)?|./g)) {
    const times = MULTIPLIERS[piece];
    if (!times) digits = /\d/.test(piece) ? Number(piece.replace(/,/g, "")) : digits * 10 + HAN_DIGITS.indexOf(piece);
    else if (times < 1e4) [part, digits] = [part + (digits || 1) * times, 0];
    else [total, part, digits] = [total + (part + digits || 1) * times, 0, 0];
  }
  return String(Math.round(total + part + digits));
}

function largeNumbers(html: string): string[] {
  const text = html.replace(/<[^>]*>/g, " ");
  return (text.match(NUMBER) ?? []).map((n) => n.replace(/\D/g, "")).filter((n) => n.length >= 4);
}

/** Whether every large number of the original is in the translation as often, however its groups are separated. */
export function numbersSurvive(original: string, translated: string, lang?: string): boolean {
  // Those in characters may stand for a number of the original, and none of them has to: "million" is one there.
  const spelled: string[] = [];
  const eastAsian = lang !== undefined && EAST_ASIAN.has(lang);
  const left = largeNumbers(eastAsian ? plainHan(translated).replace(SPELLED, (n) => (spelled.push(valueOf(n)), " ")) : translated);
  const take = (n: string, from = left) => {
    const at = from.indexOf(n);
    if (at >= 0) from.splice(at, 1);
    return at >= 0;
  };
  const kept = largeNumbers(original).every((n) => take(n) || take(n, spelled) || (lang === "th" && n.length === 4 && take(String(Number(n) + THAI_ERA))));
  // What is left over may only be a century's hundreds.
  centuries(original).forEach((n) => take(n));
  return kept && left.length === 0;
}

/** Serbian Cyrillic, in which its pack answers, letter by letter in the Latin script Karasu's Serbian is written in. */
const SERBIAN = Object.fromEntries(
  "аa бb вv гg дd ђđ еe жž зz иi јj кk лl љlj мm нn њnj оo пp рr сs тt ћć уu фf хh цc чč џdž шš".split(" ").map((p) => [p[0], p.slice(1)]),
);

const WIDE: Record<string, string> = { ",": "，", ":": "：", ";": "；", "!": "！", "?": "？", "(": "（", ")": "）" };
const HAN = /[\p{Script=Han}，：；！？（）、。《》「」『』“”…]/u;

/** Chinese punctuation at its own width, which the packs answer in ASCII; a mark between foreign words stays. */
function widePunctuation(html: string): string {
  const wide = (text: string) =>
    text
      .replace(/\(([^()]*\p{Script=Han}[^()]*)\)/gu, "（$1）")
      .replace(/&\w+;|[,:;!?()]/g, (mark, at: number) => (HAN.test(text[at - 1] ?? "") || HAN.test(text[at + 1] ?? "") ? (WIDE[mark] ?? mark) : mark));
  return html.replace(/[^<>]+(?=<|$)/g, wide);
}

/** The engine's answer in the script the app's texts have in that language. */
export function inAppScript(lang: string, html: string): string {
  if (lang.startsWith("zh-")) return widePunctuation(html);
  if (lang !== "sr") return html;
  return html.replace(/[\u0400-\u04ff]/g, (letter, at: number) => {
    const latin = SERBIAN[letter.toLowerCase()];
    if (!latin) return letter;
    if (letter === letter.toLowerCase()) return latin;
    const next = html[at + 1] ?? "";
    // "Њ" opens a name as "Nj" and stands in capitals as "NJ".
    return next !== next.toLowerCase() ? latin.toUpperCase() : latin[0].toUpperCase() + latin.slice(1);
  });
}
