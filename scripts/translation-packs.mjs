#!/usr/bin/env node
// Fetches and checks the language packs packaging/bergamot/packs.json names, and looks whether Mozilla still has them.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: translation-packs.mjs fetch|check <folder> [language] | reach";
const KINDS = ["lex", "model", "vocab"];
/** What a pack holds whose English and other vocabulary are two files, which Mozilla calls srcvocab and trgvocab. */
const SPLIT_KINDS = ["lex", "model", "target-vocab", "vocab"];
const STORE = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/";

/** Mozilla's own code for a language, where it differs from the app's. */
const MOZILLA_CODE = { fil: "tl", "zh-Hans": "zh", "zh-Hant": "zh_hant" };

/** What is wrong with the list, in words; an empty answer is a good list. */
export function problems(list) {
  const found = [];
  const names = list.files.map((f) => f.name);
  if (new Set(names).size !== names.length) found.push("a file name is there twice");
  for (const lang of new Set(list.files.map((f) => f.lang))) {
    const files = list.files.filter((f) => f.lang === lang);
    const kinds = files.map((f) => f.kind).sort();
    const wanted = files.some((f) => /^(src|trg)vocab\./.test(f.name)) ? SPLIT_KINDS : KINDS;
    if (kinds.join() !== wanted.join()) found.push(`${lang} holds ${kinds.join(", ")} and not ${wanted.join(", ")}`);
  }
  const count = (n) => Number.isInteger(n) && n > 0;
  for (const f of list.files) {
    const there = f.source.startsWith(`${STORE}en-${MOZILLA_CODE[f.lang] ?? f.lang}/`) && f.source.endsWith(`/${f.name}.gz`);
    if (!/^[0-9a-f]{64}$/.test(f.sha256) || !count(f.size) || !count(f.packed) || !/^[\w.-]+$/.test(f.name) || !there) {
      found.push(`${f.name} needs a plain name, both sizes, a SHA-256 and its address in Mozilla's store`);
    }
  }
  return found;
}

/** The files Mozilla no longer has as listed, asked by `head` one after another; an app out there would fail on each. */
export async function unreachable(list, head) {
  const found = [];
  for (const { name, source, packed } of list.files) {
    try {
      const { status, length } = await head(source);
      if (status !== 200) found.push(`${name}: ${source} answered ${status}`);
      else if (length !== packed) found.push(`${name}: ${source} has ${length} bytes and not ${packed}`);
    } catch (e) {
      found.push(`${name}: ${source} could not be asked: ${e.cause ?? e.message}`);
    }
  }
  return found;
}

/** Refuses bytes that are not the listed file. */
function hold(file, bytes) {
  if (bytes.length !== file.size) throw new Error(`${file.name} has ${bytes.length} bytes and not ${file.size}.`);
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== file.sha256) throw new Error(`${file.name} has the right size and another SHA-256 than the list.`);
  return bytes;
}

/** Asks three times, since a server may stumble; a file that is not there is not asked for again. */
async function ask(url, method) {
  for (let tries = 1; ; tries++) {
    const answer = await fetch(url, { method }).catch((e) => (tries === 3 ? Promise.reject(e) : null));
    if (answer && (tries === 3 || answer.status < 500)) return answer;
    await new Promise((done) => setTimeout(done, tries * 5000));
  }
}

async function main() {
  const [command, folder, lang] = process.argv.slice(2);
  const list = JSON.parse(readFileSync(path.join(ROOT, "packaging/bergamot/packs.json"), "utf8"));
  const wrong = problems(list);
  if (wrong.length > 0) throw new Error(wrong.join("\n"));

  if (command === "reach") {
    const gone = await unreachable(list, async (url) => {
      const answer = await ask(url, "HEAD");
      return { status: answer.status, length: Number(answer.headers.get("content-length")) };
    });
    if (gone.length > 0) throw new Error(`Mozilla no longer has these language packs as Karasu expects them:\n${gone.join("\n")}`);
    console.log(`Mozilla still has all ${list.files.length} files of the language packs.`);
    return;
  }

  if (!folder || !["fetch", "check"].includes(command)) throw new Error(USAGE);
  const files = list.files.filter((f) => !lang || f.lang === lang);
  if (files.length === 0) throw new Error(`no pack for ${lang}`);
  if (command === "fetch") {
    mkdirSync(folder, { recursive: true });
    for (const file of files) {
      const answer = await ask(file.source, "GET");
      if (!answer.ok) throw new Error(`${file.source} answered ${answer.status} ${answer.statusText}`);
      const bytes = gunzipSync(Buffer.from(await answer.arrayBuffer()), { maxOutputLength: file.size });
      writeFileSync(path.join(folder, file.name), hold(file, bytes));
      console.log(`${file.name} ${file.size} bytes, ${file.sha256}`);
    }
    return;
  }
  for (const file of files) hold(file, readFileSync(path.join(folder, file.name)));
  const others = readdirSync(folder).filter((name) => !files.some((f) => f.name === name));
  if (others.length > 0) throw new Error(`${folder} also holds ${others.join(", ")}`);
  console.log(`${files.length} files are the listed ones`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
