import { describe, expect, it } from "vitest";

/** What the release needs from its workflows, read off the files: a runner that exists and the glibc it builds against. */

// Vite's glob rather than `node:fs` (no node types in the frontend tsconfig); the options must stay an inline literal.
const WORKFLOWS = import.meta.glob("/.github/workflows/*.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("the workflows' runners", () => {
  it("name no image GitHub is retiring", () => {
    expect(Object.keys(WORKFLOWS).length).toBeGreaterThan(5);
    for (const [file, text] of Object.entries(WORKFLOWS)) {
      expect(text, `${file}: ubuntu-22.04 ends on 2027-04-17`).not.toMatch(/runs-on: ubuntu-22\.04/);
    }
  });

  it("compile the Linux build inside Ubuntu 22.04, whose glibc is the promised floor", () => {
    const release = WORKFLOWS["/.github/workflows/release.yml"] ?? "";
    const linux = release.split(/\n(?= {2}[\w-]+:\r?\n)/).find((job) => job.trimStart().startsWith("build-linux:")) ?? "";
    expect(linux).toMatch(/scripts\/ubuntu-2204\.sh npx tauri build/);
    expect(linux).not.toMatch(/run: (npx tauri build|npm run verify)/);
  });
});
