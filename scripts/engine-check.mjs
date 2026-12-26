#!/usr/bin/env node
// Translates many texts, long ones among them, with a freshly built engine: a build alone does not show that it runs.
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const [engineDir, packDir, lang = "de"] = process.argv.slice(2);
if (!engineDir || !packDir) throw new Error("usage: engine-check.mjs <engine folder> <pack folder> [language]");

/** The settings the app's worker gives the engine, which reads them as YAML. */
const CONFIG = `
beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;

// Written for this check, in the manner of a synopsis: names, numbers, dashes, quotes and questions.
const SENTENCES = [
  "The harbour town of Aldermoor has not seen the sun for eleven years.",
  "When the last lamplighter vanishes, his daughter Mara inherits a brass key, a stack of unpaid bills and a map that changes every night.",
  "She is not brave, and she is the first to say so.",
  "Still, somebody has to climb the tower before winter comes, and nobody else has volunteered.",
  "On the way she meets Tobias Wren, a clockmaker who claims to be 312 years old and who has forgotten how to laugh.",
  "“You are late,” he says, although they have never met.",
  "Together they cross the frozen marshes, argue about the shortest route, lose two horses and one boat, and discover that the lamps were never meant to keep the dark away - they were meant to keep something asleep.",
  "Can a promise made by a stranger bind an entire city?",
  "The council says no; the bells say otherwise.",
  "Meanwhile, in the capital, a young clerk finds the same map in a drawer that should have been empty.",
  "Nothing in the archive explains it.",
  "He copies it by hand, one street at a time, until the copy begins to move as well.",
  "Every seventh page of the ledger has been torn out, and the ink on the eighth is still wet.",
  "Based on a stage play that ran for a single evening, the story follows both of them through a year in which every season arrives in the wrong order.",
  "Friends become rivals, rivals become family, and the one person who knew the truth from the beginning refuses to speak before anyone asks the right question.",
  "It is a quiet tale about courage, grief, bad weather and very good soup.",
  "Then the tower rings.",
  "The second season continues directly after the festival and adapts volumes 4 to 9.",
  "Note: the first episode was shown early at an event in Kyoto on 3 March 2019.",
];

/** Joined they are sentences of up to 110 words, which overrun the 64 KB stack a newer compiler gives by default. */
const CLAUSES = [
  "Because the bridge had been closed since the flood",
  "because the ferryman would only sail for people who could tell him a story he had not heard before",
  "because Mara had by then told him every story she knew",
  "including the ones she had promised her mother never to repeat",
  "and because the horses refused to enter the water",
  "they waited on the pier until dawn",
  "counting the lights on the other shore",
  "pretending not to notice that one light fewer burned each time",
  "sharing the last of the bread",
  "listening to the bells of the drowned chapel",
  "and wondering which of them would be the first to turn back",
];

/** Starts the engine as the app's worker does, outside a browser. */
async function start() {
  const box = vm.createContext({
    importScripts() {},
    self: { location: { href: "file:///engine/" } },
    console: { ...console, log() {} },
    WebAssembly, performance, TextDecoder, TextEncoder, setTimeout, clearTimeout, URL, crypto, Date, Math,
    Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array,
    ArrayBuffer, SharedArrayBuffer, BigInt64Array, BigUint64Array,
  });
  vm.runInContext(`${readFileSync(path.join(engineDir, "bergamot-translator.js"), "utf8")};globalThis.loadBergamot = loadBergamot`, box);
  const wasmBinary = readFileSync(path.join(engineDir, "bergamot-translator.wasm"));
  return new Promise((resolve, reject) => {
    const loaded = box.loadBergamot({
      print() {},
      onAbort: (why) => reject(new Error(`the engine stopped: ${why}`)),
      onRuntimeInitialized: () => setTimeout(() => resolve(loaded)),
      wasmBinary,
    });
  });
}

const b = await start();
const pack = JSON.parse(readFileSync(new URL("../packaging/bergamot/packs.json", import.meta.url), "utf8")).files.filter((f) => f.lang === lang);
const load = (kind, alignment) => {
  const bytes = readFileSync(path.join(packDir, pack.find((f) => f.kind === kind).name));
  const memory = new b.AlignedMemory(bytes.length, alignment);
  memory.getByteArrayView().set(bytes);
  return memory;
};
const vocabs = new b.AlignedMemoryList();
pack.filter((f) => f.kind.endsWith("vocab")).forEach((f) => vocabs.push_back(load(f.kind, 64)));
const model = new b.TranslationModel("en", lang, CONFIG, load("model", 256), load("lex", 64), vocabs, null);
const service = new b.BlockingService({ cacheSize: 0 });

/** One translation as the app asks for it: HTML in, HTML out, a new request each time. */
function translate(html) {
  const [texts, options] = [new b.VectorString(), new b.VectorResponseOptions()];
  texts.push_back(html);
  options.push_back({ qualityScores: false, alignment: true, html: true });
  return service.translate(model, texts, options).get(0).getTranslatedText();
}

// Long sentences, each other one alone, then runs of up to about 2,700 characters, some with a link and line breaks.
const longSentences = Array.from({ length: 24 }, (_, i) => `${CLAUSES.slice(i % 3, CLAUSES.length - (i % 4)).map((c, k) => (k === i % 7 ? c.toUpperCase() : c)).join(", ")}.`);
const texts = [...new Set(longSentences), ...SENTENCES];
for (const [length, joint] of [[4, " "], [9, "<br><br>"], [28, " "]]) {
  for (let from = 0; from < SENTENCES.length; from++) {
    const run = Array.from({ length }, (_, i) => SENTENCES[(from * 7 + i * 3 + (i * i) % 5) % SENTENCES.length]);
    if (from % 2) run[1] = run[1].replace(/(\S+ \S+)/, '<a id="l0">$1</a>');
    texts.push(run.join(joint));
  }
}
const bare = (html) => html.replace(/<[^>]*>/g, "").trim();
const began = performance.now();
const failed = [];
for (const [i, text] of texts.entries()) {
  try {
    const answer = translate(text);
    const share = bare(answer).length / bare(text).length;
    if (!(share > 0.6 && share < 2) || bare(answer) === bare(text)) failed.push(`${i}: ${text.length} characters came back as ${answer.length}`);
  } catch (e) {
    failed.push(`${i}: ${text.length} characters: ${typeof e === "number" ? `native error ${e}` : e}`);
    break; // An engine that has trapped once answers nothing sensible any more.
  }
}
const longest = Math.max(...texts.map((t) => t.length));
console.log(`${texts.length} texts into ${lang}, the longest of ${longest} characters, in ${Math.round((performance.now() - began) / 1000)} s; ${failed.length} failed`);
if (failed.length > 0) {
  console.error(failed.slice(0, 5).join("\n"));
  process.exitCode = 1;
} else console.log(`For example: ${translate(SENTENCES[0])}`);
