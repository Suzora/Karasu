import { describe, expect, it } from "vitest";
import { notes, problems, publish, TAG, type Api, type PackList } from "../../scripts/translation-packs.mjs";

/** The release the language packs come from: what may be in it, and that it never takes the place of a Karasu version. */

// Vite's glob rather than `node:fs` (no node types in the frontend tsconfig); the options must stay an inline literal.
const LIST = import.meta.glob("/packaging/bergamot/packs.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const WORKFLOWS = import.meta.glob("/.github/workflows/*.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const list = JSON.parse(LIST["/packaging/bergamot/packs.json"]) as PackList;
const workflow = (name: string) => WORKFLOWS[`/.github/workflows/${name}.yml`] ?? "";

const bytes = new Uint8Array([1, 2, 3]);
const files = [{ name: "a.bin", bytes, sha256: "aa" }, { name: "LICENSE.txt", bytes, sha256: "bb" }];

/** A stand-in for GitHub's releases that behaves as the real one does towards the calls the script makes. */
function github(given: { releases?: object[]; refs?: string[]; steals?: boolean; damages?: boolean; publishFails?: boolean } = {}) {
  const stable = { id: 1, tag_name: "v1.128.0", draft: false, prerelease: false };
  const all: Record<string, unknown>[] = [stable, ...((given.releases ?? []) as Record<string, unknown>[])];
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let latest: Record<string, unknown> = stable;
  const api: Api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith("/releases/latest")) return latest;
    if (method === "GET" && path.includes("/releases?")) return path.endsWith("page=1") ? all : [];
    if (path.includes("/git/matching-refs/tags/")) return (given.refs ?? []).map((ref) => ({ ref }));
    if (method === "POST" && path.endsWith("/releases")) {
      const made = { id: 7, upload_url: "https://uploads.example/7/assets{?name,label}", ...(body as object) };
      all.push(made);
      return made;
    }
    if (path.startsWith("https://uploads.example/")) return { size: 3, digest: `sha256:${given.damages ? "cc" : path.includes("LICENSE") ? "bb" : "aa"}` };
    if (method === "PATCH") {
      if (given.publishFails) throw new Error("502");
      const release = Object.assign(all.find((r) => r.id === 7) ?? {}, body);
      if (given.steals) latest = release;
      return release;
    }
    if (method === "DELETE") return all.splice(all.findIndex((r) => r.id === 7), 1);
    return all.find((r) => path.endsWith(`/releases/tags/${String(r.tag_name)}`));
  };
  return { api, all, writes: () => calls.filter((c) => c.method !== "GET") };
}
const run = (api: Api) => publish({ list, files, api, repo: "o/r", sha: "abc" });

describe("the list of language packs", () => {
  it("names three files per language, each by its hash and from Mozilla", () => {
    expect(problems(list)).toEqual([]);
    expect(list.files.map((f) => `${f.lang} ${f.kind}`)).toEqual(["de model", "de lex", "de vocab", "es model", "es lex", "es vocab"]);
  });

  it("is refused with a tag that could pass for a version, a repeated name or a hash that is none", () => {
    for (const tag of ["v2", "v1.2.3", "latest", "translation-packs", "translation-packs-1-v2"]) expect(problems({ ...list, tag }), tag).toHaveLength(1);
    expect(problems({ ...list, files: [list.files[0], list.files[0], list.files[2]] })).not.toEqual([]);
    expect(problems({ ...list, files: list.files.map((f) => ({ ...f, sha256: "0" })) })).toHaveLength(6);
    expect(problems({ ...list, files: list.files.map((f) => ({ ...f, source: "https://example.com/x" })) })).toHaveLength(6);
    expect(problems({ ...list, files: list.files.slice(1) })).toHaveLength(1);
  });

  it("is told to readers with every hash, its source, its licence and that it is no version of Karasu", () => {
    const text = notes(list);
    for (const f of list.files) expect(text).toContain(f.sha256);
    expect(text).toMatch(/not a version of Karasu/);
    expect(text).toContain("MPL-2.0");
    expect(text).toContain("github.com/mozilla/translations");
  });
});

describe("publishing the packs", () => {
  it("makes a prerelease that is never the latest, as a draft until every file is in", async () => {
    const { api, all, writes } = github();
    await run(api);
    const kept = { prerelease: true, make_latest: "false" };
    expect(writes().map((c) => c.method)).toEqual(["POST", "POST", "POST", "PATCH"]);
    expect(writes()[0].body).toMatchObject({ tag_name: "translation-packs-1", target_commitish: "abc", draft: true, ...kept });
    expect(writes()[3].body).toEqual({ draft: false, ...kept });
    expect(all[all.length - 1]).toMatchObject({ draft: false, prerelease: true });
  });

  it.each([
    ["a release", { releases: [{ id: 3, tag_name: "translation-packs-1", draft: false }] }],
    ["a draft", { releases: [{ id: 3, tag_name: "translation-packs-1", draft: true }] }],
    ["a bare tag", { refs: ["refs/tags/translation-packs-1"] }],
  ])("writes nothing where %s has the name already", async (_, given) => {
    const { api, writes } = github(given);
    await expect(run(api)).rejects.toThrow(/exists already/);
    expect(writes()).toEqual([]);
  });

  it("does not mistake a longer number for its own", async () => {
    const { api } = github({ refs: ["refs/tags/translation-packs-10"], releases: [{ id: 3, tag_name: "translation-packs-10" }] });
    await expect(run(api)).resolves.toBeDefined();
  });

  it.each([["GitHub holds another file", { damages: true }], ["it cannot be published", { publishFails: true }]])("takes its draft away again when %s", async (_, given) => {
    const { api, all } = github(given);
    await expect(run(api)).rejects.toThrow();
    expect(all).toHaveLength(1);
  });

  it("fails loudly when it became the latest release, where every Stable looks for its update", async () => {
    await expect(run(github({ steals: true }).api)).rejects.toThrow(/releases\/latest.*v1\.128\.0/s);
  });

  it("refuses a tag the release build or F-Droid would take for a version", async () => {
    const { api, writes } = github();
    await expect(publish({ list: { ...list, tag: "v2.0.0" }, files, api, repo: "o/r", sha: "abc" })).rejects.toThrow(/tag/);
    expect(writes()).toEqual([]);
    expect(list.tag).toMatch(TAG);
    expect(list.tag).not.toMatch(/^v/);
    expect(workflow("release")).toContain('tags: ["v*"]');
  });
});

describe("the workflow that publishes them", () => {
  const jobs = workflow("translation-packs").split(/\n(?= {2}[\w-]+:\r?\n)/);

  it("starts by hand only, and only checks unless it is told to publish", () => {
    const triggers = /\non:\n([\s\S]*?)\n\S/.exec(workflow("translation-packs"))?.[1] ?? "";
    expect(triggers.match(/^ {2}\w+/gm)).toEqual(["  workflow_dispatch"]);
    expect(triggers).toMatch(/publish:[\s\S]*type: boolean[\s\S]*default: false/);
  });

  it("may write in the job that publishes and nowhere else, from main alone", () => {
    const writing = jobs.filter((job) => job.includes("contents: write"));
    expect(writing).toHaveLength(1);
    expect(writing[0]).toMatch(/^ {2}publish:/);
    expect(writing[0]).toMatch(/if: inputs\.publish && github\.ref == 'refs\/heads\/main'/);
    expect(writing[0]).toContain("needs: check");
  });
});
