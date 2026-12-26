import { describe, expect, it } from "vitest";
import { problems, unreachable, type PackList } from "../../scripts/translation-packs.mjs";

/** The language packs Karasu downloads from Mozilla's store: what the list may hold, and the weekly look at the addresses. */

// Vite's glob rather than `node:fs` (no node types in the frontend tsconfig); the options must stay an inline literal.
const LIST = import.meta.glob("/packaging/bergamot/packs.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const WORKFLOWS = import.meta.glob("/.github/workflows/*.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const list = JSON.parse(LIST["/packaging/bergamot/packs.json"]) as PackList;

describe("the list of language packs", () => {
  it("names every file of each language, each by its hash and at its address in Mozilla's store", () => {
    expect(problems(list)).toEqual([]);
    const languages = [...new Set(list.files.map((f) => f.lang))];
    expect(languages).toHaveLength(36);
    const two = ["ja", "ko", "zh-Hans", "zh-Hant"];
    const kinds = (l: string) => ["model", "lex", "vocab", ...(two.includes(l) ? ["target-vocab"] : [])];
    expect(list.files.map((f) => `${f.lang} ${f.kind}`)).toEqual(languages.flatMap((l) => kinds(l).map((kind) => `${l} ${kind}`)));
  });

  it("is refused with a repeated name, a missing file, a hash or a size that is none, or another source", () => {
    const all = (change: object) => problems({ files: list.files.map((f) => ({ ...f, ...change })) });
    expect(problems({ files: [list.files[0], list.files[0], list.files[2]] })).not.toEqual([]);
    expect(problems({ files: list.files.slice(1) })).toHaveLength(1);
    expect(problems({ files: list.files.filter((f) => f.name !== "trgvocab.enja.spm") })).toEqual(["ja holds lex, model, vocab and not lex, model, target-vocab, vocab"]);
    for (const change of [{ sha256: "0" }, { packed: 0 }, { source: "https://example.com/model.gz" }]) expect(all(change)).toHaveLength(list.files.length);
  });
});

describe("the weekly look at the addresses", () => {
  const sizes = new Map(list.files.map((f) => [f.source, f.packed]));

  it("is content while every file is there at its size", async () => {
    const asked: string[] = [];
    expect(await unreachable(list, async (url) => (asked.push(url), { status: 200, length: sizes.get(url) ?? 0 }))).toEqual([]);
    expect(asked).toEqual([...sizes.keys()]);
  });

  it("names the file that is gone, has another size or cannot be asked about, and looks at the others too", async () => {
    const [gone, other, broken] = list.files.map((f) => f.source);
    const found = await unreachable(list, async (url) => {
      if (url === broken) throw new Error("no route");
      return { status: url === gone ? 404 : 200, length: url === other ? 5 : (sizes.get(url) ?? 0) };
    });
    expect(found).toHaveLength(3);
    expect(found[0]).toMatch(/^model.*404/);
    expect(found[1]).toMatch(new RegExp(`^lex.* 5 .*${list.files[1].packed}`));
    expect(found[2]).toMatch(/^vocab.*no route/);
  });

  it("runs every week, on its own even when a link elsewhere is dead", () => {
    const links = WORKFLOWS["/.github/workflows/links.yml"] ?? "";
    expect(links).toMatch(/schedule:\s+- cron:/);
    const step = links.split(/\n(?=\s*- (?:name|uses):)/).find((s) => s.includes("translation-packs.mjs reach"));
    expect(step).toContain("if: ${{ !cancelled() }}");
  });

  it("is the only thing left of publishing them, since Karasu passes no pack on", () => {
    expect(Object.keys(WORKFLOWS).filter((file) => file.includes("translation-packs"))).toEqual([]);
  });
});
