#!/usr/bin/env node
// Fetches, checks and publishes the language packs that packaging/bergamot/packs.json names.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LICENCE = { name: "LICENSE-MPL-2.0.txt", file: "packaging/bergamot/LICENSE-MPL-2.0.txt" };
const USAGE = "usage: translation-packs.mjs fetch|download|check <folder> [language] | publish <folder>";

/** No `v` in front, or release.yml would build it and F-Droid would take it for a version of Karasu. */
export const TAG = /^translation-packs-\d+$/;
const KINDS = ["lex", "model", "vocab"];
const MOZILLA = "https://firefox-settings-attachments.cdn.mozilla.net/";

/** What is wrong with the list, in words; an empty answer is a good list. */
export function problems(list) {
  const found = [];
  if (!TAG.test(list.tag)) found.push(`the tag ${list.tag} is not translation-packs-<number>`);
  const names = list.files.map((f) => f.name);
  if (new Set(names).size !== names.length) found.push("a file name is there twice");
  for (const lang of new Set(list.files.map((f) => f.lang))) {
    const kinds = list.files.filter((f) => f.lang === lang).map((f) => f.kind).sort();
    if (kinds.join() !== KINDS.join()) found.push(`${lang} holds ${kinds.join(", ")} and not ${KINDS.join(", ")}`);
  }
  for (const f of list.files) {
    const good = /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.size) && f.size > 0 && /^[\w.-]+$/.test(f.name) && f.source.startsWith(MOZILLA);
    if (!good) found.push(`${f.name} needs a plain name, a size, a SHA-256 and a source at Mozilla`);
  }
  return found;
}

/** The text of the release, for a reader who finds it among Karasu's versions. */
export function notes(list) {
  const rows = list.files.map((f) => `| ${f.lang} | [\`${f.name}\`](${f.source}) | ${f.size} | \`${f.sha256}\` |`);
  return [
    "**This is not a version of Karasu.** These are the language packs Karasu uses to translate descriptions on your device. It downloads one from here when you ask it to; there is nothing to install by hand.",
    `The files are Mozilla's, version ${list.version} as Firefox Translations gets them, unpacked and otherwise unchanged. Mozilla trains them with the tools in [mozilla/translations](https://github.com/mozilla/translations) and publishes them under MPL-2.0; the text of that licence is attached as \`${LICENCE.name}\`.`,
    ["| Into | File, linked to its source | Bytes | SHA-256 |", "| --- | --- | --- | --- |", ...rows].join("\n"),
  ].join("\n\n");
}

/** Publishes the files as a prerelease of their own; whatever goes wrong before that takes the draft away again. */
export async function publish({ list, files, api, repo, sha }) {
  const wrong = problems(list);
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
  const releases = `/repos/${repo}/releases`;
  const before = await api("GET", `${releases}/latest`);
  const refuse = (what) => {
    throw new Error(`${what} ${list.tag} exists already. Nothing is overwritten: new files get a new number, and a leftover draft is deleted by hand.`);
  };
  for (let page = 1, some; page === 1 || some.length > 0; page++) {
    some = await api("GET", `${releases}?per_page=100&page=${page}`);
    if (some.some((r) => r.tag_name === list.tag)) refuse("A release or draft named");
  }
  const refs = await api("GET", `/repos/${repo}/git/matching-refs/tags/${list.tag}`);
  if (refs.some((r) => r.ref === `refs/tags/${list.tag}`)) refuse("A tag named");

  const kept = { prerelease: true, make_latest: "false" };
  const name = `Language packs ${list.tag.split("-").at(-1)}`;
  const draft = await api("POST", releases, { tag_name: list.tag, target_commitish: sha, name, body: notes(list), draft: true, ...kept });
  try {
    const upload = draft.upload_url.replace(/\{.*$/, "");
    for (const file of files) {
      const asset = await api("POST", `${upload}?name=${encodeURIComponent(file.name)}`, file.bytes);
      if (asset.size !== file.bytes.length || (asset.digest ?? `sha256:${file.sha256}`) !== `sha256:${file.sha256}`) {
        throw new Error(`GitHub holds another ${file.name} than the one sent.`);
      }
    }
    await api("PATCH", `${releases}/${draft.id}`, { draft: false, ...kept });
  } catch (e) {
    await api("DELETE", `${releases}/${draft.id}`);
    throw e;
  }
  const after = await api("GET", `${releases}/latest`);
  if (after.id !== before.id) {
    throw new Error(`releases/latest was ${before.tag_name} and is ${after.tag_name} now. Every Stable looks for its update there: unless that is a newer Karasu, mark ${before.tag_name} as the latest release again at once.`);
  }
  return api("GET", `${releases}/tags/${list.tag}`);
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Refuses bytes that are not the listed file. */
function hold(file, bytes) {
  if (bytes.length !== file.size) throw new Error(`${file.name} has ${bytes.length} bytes and not ${file.size}.`);
  if (hash(bytes) !== file.sha256) throw new Error(`${file.name} has the right size and another SHA-256 than the list.`);
  return bytes;
}

/** One file over HTTP, asked for three times: a server may stumble, and a release just made may not be everywhere yet. */
async function get(url) {
  for (let tries = 1; ; tries++) {
    const answer = await fetch(url).catch((e) => ({ ok: false, status: 0, statusText: String(e.cause ?? e) }));
    if (answer.ok) return Buffer.from(await answer.arrayBuffer());
    if (tries === 3) throw new Error(`${url} answered ${answer.status} ${answer.statusText}`);
    await new Promise((done) => setTimeout(done, tries * 5000));
  }
}

/** GitHub's REST API with the job's token; an answer that is no success ends the run and says what GitHub said. */
async function github(method, where, body) {
  const url = /^https?:/.test(where) ? where : `${process.env.GITHUB_API_URL ?? "https://api.github.com"}${where}`;
  const raw = body instanceof Uint8Array;
  const headers = { accept: "application/vnd.github+json", authorization: `Bearer ${process.env.GH_TOKEN}`, "x-github-api-version": "2022-11-28" };
  if (body) headers["content-type"] = raw ? "application/octet-stream" : "application/json";
  const answer = await fetch(url, { method, headers, body: body && (raw ? body : JSON.stringify(body)) });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${where.split("?")[0]} answered ${answer.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const [command, folder, lang] = process.argv.slice(2);
  if (!command || !folder) throw new Error(USAGE);
  const list = JSON.parse(readFileSync(path.join(ROOT, "packaging/bergamot/packs.json"), "utf8"));
  const wrong = problems(list);
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
  const files = list.files.filter((f) => !lang || f.lang === lang);
  if (files.length === 0) throw new Error(`no pack for ${lang}`);
  const read = (file) => hold(file, readFileSync(path.join(folder, file.name)));
  const licence = readFileSync(path.join(ROOT, LICENCE.file));

  if (command === "fetch" || command === "download") {
    mkdirSync(folder, { recursive: true });
    const from = `https://github.com/${process.env.GITHUB_REPOSITORY ?? "Suzora/Karasu"}/releases/download/${list.tag}`;
    for (const file of files) {
      const bytes = command === "fetch" ? zlib.zstdDecompressSync(await get(file.source)) : await get(`${from}/${file.name}`);
      writeFileSync(path.join(folder, file.name), hold(file, bytes));
      console.log(`${file.name} ${file.size} bytes, ${file.sha256}`);
    }
  } else if (command === "check") {
    files.forEach(read);
    const others = readdirSync(folder).filter((name) => !files.some((f) => f.name === name));
    if (others.length > 0) throw new Error(`${folder} also holds ${others.join(", ")}`);
    console.log(`${files.length} files are the listed ones`);
  } else if (command === "publish") {
    const { GH_TOKEN, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
    if (!GH_TOKEN || !repo || !sha) throw new Error("publish needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA");
    const packs = files.map((f) => ({ name: f.name, bytes: read(f), sha256: f.sha256 }));
    const release = await publish({ list, files: [...packs, { name: LICENCE.name, bytes: licence, sha256: hash(licence) }], api: github, repo, sha });
    console.log(`Published ${release.html_url}`);
  } else throw new Error(USAGE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
