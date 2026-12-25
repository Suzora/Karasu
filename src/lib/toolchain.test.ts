import { describe, expect, it } from "vitest";

/** One Rust version everywhere: the file rustup reads and every CI step that installs a toolchain must agree. */

// Vite's glob rather than `node:fs` (no node types in the frontend tsconfig); the options must stay an inline literal.
const PIN_FILE = import.meta.glob("/rust-toolchain.toml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const WORKFLOWS = import.meta.glob("/.github/workflows/*.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const RECIPE = import.meta.glob("/packaging/fdroid/dev.kyu.karasu.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const ENGINE = import.meta.glob("/packaging/bergamot/build.sh", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("the translation engine F-Droid builds", () => {
  it("comes from the commit our own build names", () => {
    const commit = /^commit=([0-9a-f]{40})$/m.exec(ENGINE["/packaging/bergamot/build.sh"] ?? "")?.[1];
    expect(commit).toBeDefined();
    expect(RECIPE["/packaging/fdroid/dev.kyu.karasu.yml"]).toContain(`packaging/bergamot/fetch-source.sh ${commit}`);
  });
});

describe("the Rust toolchain pin", () => {
  const pin = /channel = "(\d+\.\d+\.\d+)"/.exec(PIN_FILE["/rust-toolchain.toml"] ?? "")?.[1];

  it("is an exact version, so a rebuild elsewhere compiles the same code", () => {
    expect(pin).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("is the version every workflow installs", () => {
    expect(Object.keys(WORKFLOWS).length).toBeGreaterThan(5);
    for (const [file, text] of Object.entries(WORKFLOWS)) {
      const steps = text.split(/\n(?=\s*- (?:name|uses):)/).filter((s) => s.includes("dtolnay/rust-toolchain@"));
      for (const step of steps) {
        expect(step, `${file}: a rust-toolchain step without the pin`).toContain(`toolchain: ${pin}`);
      }
    }
  });

  it("comes with clippy in every job that runs it", () => {
    for (const [file, text] of Object.entries(WORKFLOWS)) {
      const jobs = text.split(/\n(?= {2}[\w-]+:\r?\n)/).filter((j) => j.includes("cargo clippy"));
      for (const job of jobs) {
        const setup = job.split(/\n(?=\s*- (?:name|uses):)/).find((s) => s.includes("dtolnay/rust-toolchain@"));
        expect(setup, `${file}: a job runs clippy without installing it`).toMatch(/components:.*\bclippy\b/);
      }
    }
  });

  it("is what the F-Droid recipe asks rustup for", () => {
    expect(RECIPE["/packaging/fdroid/dev.kyu.karasu.yml"]).toContain(`rustup toolchain install ${pin} `);
  });
});
