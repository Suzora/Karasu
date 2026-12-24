import { describe, expect, it } from "vitest";

/** What the release needs from its workflows, read off the files: a runner that exists and checks that all start. */

// Vite's glob rather than `node:fs` (no node types in the frontend tsconfig); the options must stay an inline literal.
const WORKFLOWS = import.meta.glob("/.github/workflows/*.yml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const steps = (text: string) => text.split(/\n(?=\s*- (?:name|uses):)/);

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

  it("pack the AppImage on Ubuntu 24.04, whose WebKitGTK still gets fixes, and compile nothing there", () => {
    const release = WORKFLOWS["/.github/workflows/release.yml"] ?? "";
    expect(release).toMatch(/scripts\/ubuntu-2204\.sh npx tauri build --bundles deb,rpm/);
    expect(release).toMatch(/scripts\/ubuntu-2404\.sh npx tauri bundle --bundles appimage/);
    expect(release).not.toMatch(/ubuntu-2404\.sh npx tauri build/);
  });
});

describe("the Windows build", () => {
  it("is started before it can be released, and one that does not stay up stops the release", () => {
    const all = steps(WORKFLOWS["/.github/workflows/release.yml"] ?? "");
    const smoke = all.findIndex((s) => s.includes("scripts/release/smoke-windows.ps1"));
    expect(smoke).toBeGreaterThan(all.findIndex((s) => s.includes("npx tauri build --config")));
    expect(all[smoke]).not.toContain("continue-on-error");
  });
});

describe("the steps after a Stable is published", () => {
  const all = steps(WORKFLOWS["/.github/workflows/release.yml"] ?? "");
  const published = all.findIndex((s) => s.includes("softprops/action-gh-release@"));
  const stable = all.slice(published + 1).filter((s) => /if:.*prerelease == 'false'/.test(s));

  it("are found", () => {
    expect(published).toBeGreaterThan(0);
    expect(all[published]).toContain("id: release");
    expect(stable.length).toBeGreaterThanOrEqual(3);
  });

  it("each run once the release is out, whatever the step before them did", () => {
    for (const step of stable) {
      const condition = /if: (.*)/.exec(step)?.[1] ?? "";
      expect(condition, step.split("\n")[0]).toContain("!cancelled()");
      expect(condition, step.split("\n")[0]).toContain("steps.release.outcome == 'success'");
    }
  });
});
