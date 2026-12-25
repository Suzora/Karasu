import { describe, expect, it } from "vitest";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";

/** The APK carries its own copy of the notices file, and a second copy of a licence file goes stale silently. */

const ROOT = "/THIRD-PARTY-NOTICES.md";
const BUNDLED = "/src-tauri/gen/android/app/src/main/assets/THIRD-PARTY-NOTICES.md";

// A `?raw` glob because the tsconfig knows no Node API; options inline, since Vite rewrites them at transform time.
const FILES = {
  ...(import.meta.glob("/THIRD-PARTY-NOTICES.md", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>),
  ...(import.meta.glob(
    "/src-tauri/gen/android/app/src/main/assets/THIRD-PARTY-NOTICES.md",
    { query: "?raw", import: "default", eager: true },
  ) as Record<string, string>),
};

describe("third-party notices", () => {
  // Without this the text comparison passes vacuously when a path moves: `undefined === undefined`.
  it("finds both copies", () => {
    expect(Object.keys(FILES).sort()).toEqual([ROOT, BUNDLED].sort());
  });

  it("ships the same text it publishes", () => {
    // Compared whole rather than by hash so a mismatch prints the drifting lines.
    expect(FILES[BUNDLED]).toBe(FILES[ROOT]);
  });

  it("names the engine it ships by its exact version, and the licence of the engine and the packs", () => {
    const engine = import.meta.glob("/public/bergamot/bergamot-translator.js", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const version = /BERGAMOT_VERSION_FULL = "([^"]+)"/.exec(Object.values(engine)[0] ?? "")?.[1];
    expect(version).toMatch(/^v\d/);
    const section = (title: string) => FILES[ROOT].split(`\n## ${title}\n`)[1]?.split("\n## ")[0] ?? "";
    expect(section("Translation engine")).toContain(`\`${version}\``);
    expect(section("Translation engine")).toContain("MPL-2.0");
    expect(section("Translation engine")).toContain(`github.com/mozilla/translations/tree/${version?.split("+")[1]}`);
    expect(section("Data fetched at runtime")).toMatch(/\*\*Language packs\*\*.*MPL-2\.0/);
  });

  describe("the texts a binary has to carry along", () => {
    const section = (title: string) => FILES[ROOT].split(`\n## ${title}\n`)[1]?.split("\n## ")[0] ?? "";
    /** The parts one licence covers in the engine's table, by the name they are linked or written under. */
    const parts = (licence: RegExp) =>
      section("Translation engine").split("\n").filter((row) => licence.test(row.split("|")[2] ?? ""))
        .flatMap((row) => [...(row.split("|")[1] ?? "").matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]));
    /** The fenced text under a part's own heading. */
    const text = (name: string) => section("Licence texts").split(`\n#### ${name}\n`)[1]?.split("\n### ")[0]?.split("\n#### ")[0]?.split("```")[1] ?? "";

    it("says of each BSD part whether it has two or three clauses, and prints exactly that text", () => {
      const [two, three] = [parts(/BSD, two clauses/), parts(/BSD, three clauses/)];
      expect(two).toEqual(["Pathie"]);
      expect(three).toEqual(["Protocol Buffers", "Darts-clone", "CLI11", "umHalf"]);
      expect(section("Translation engine")).not.toMatch(/two or three/);
      for (const name of [...two, ...three]) {
        expect(text(name), name).toMatch(/^\S*\s*[^\n]*Copyright /);
        expect(text(name), name).toMatch(/Redistributions\s+in\s+binary\s+form/);
        expect(text(name), name).toMatch(/EVEN\s+IF\s+ADVISED/);
        expect(/Neither\s+the\s+name/.test(text(name)), name).toBe(three.includes(name));
      }
    });

    it("prints the text of every crate that comes under BSD alone", () => {
      const named = /BSD-3-Clause alone \(([^)]+)\)/.exec(section("Rust crates"))?.[1].match(/[\w-]+/g) ?? [];
      expect(named).toEqual(["alloc-no-stdlib", "alloc-stdlib", "subtle"]);
      const headed = [...section("Licence texts").matchAll(/\n#### (.+)\n/g)].map((m) => m[1]);
      for (const crate of named) {
        const heading = headed.find((h) => h.split(/, | and /).includes(crate));
        expect(heading, crate).toBeDefined();
        expect(text(heading ?? ""), crate).toMatch(/Neither\s+the\s+name/);
      }
    });

    it("names the holder of every part of the engine that comes under MIT", () => {
      const holders = section("Licence texts").split("\n### The MIT License\n")[1]?.split("\n### ")[0] ?? "";
      const named = parts(/^ MIT/);
      expect(named).toEqual(["Marian", "intgemm", "yaml-cpp", "spdlog", "cnpy", "phf", "ONNX.js", "musl", "Emscripten"]);
      for (const name of named) expect(holders, name).toMatch(new RegExp(`\\n${name}: Copyright .{6}`));
    });
  });

  it("says in the offer to fetch a pack whose it is and under which licence", () => {
    for (const { detail } of [en, de]) {
      expect(detail.translatePack).toContain("Mozilla");
      expect(detail.translatePack).toContain("MPL-2.0");
    }
  });
});
