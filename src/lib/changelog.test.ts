import { describe, expect, it } from "vitest";
import { addEntries, changelogTrailers, findSection, resolveSince } from "../../scripts/changelog-section.mjs";

/** `scripts/changelog.mjs`'s edit to the Unreleased section, without git: the entries are what `collect` would hand it. */

const RELEASE = "## 1.32.0 — 2026-10-03\n\nThe first Stable release since 1.0.0.\n";
const changelog = (unreleased: string, after = RELEASE) => `# Changelog\n\n${unreleased}${after}`;

const fixed = (text: string) => ({ group: "Fixed", text });

describe("adding entries to the Unreleased section", () => {
  it("keeps the blank line before the release heading when it opens a group", () => {
    const file = changelog("## Unreleased\n\n<!-- generated-through: d71187f -->\n\n");
    expect(addEntries(file, [fixed("A fix.")], "79acbe2")).toBe(
      changelog("## Unreleased\n\n<!-- generated-through: 79acbe2 -->\n\n### Fixed\n\n- A fix.\n\n"),
    );
  });

  it("keeps the blank line before the release heading when it extends the last group", () => {
    const file = changelog("## Unreleased\n\n<!-- generated-through: d71187f -->\n\n### Fixed\n\n- A fix.\n\n");
    expect(addEntries(file, [fixed("Another fix.")], "79acbe2")).toBe(
      changelog("## Unreleased\n\n<!-- generated-through: 79acbe2 -->\n\n### Fixed\n\n- A fix.\n- Another fix.\n\n"),
    );
  });

  it("restores the blank line a section had already lost", () => {
    const file = changelog("## Unreleased\n\n<!-- generated-through: d71187f -->\n\n### Fixed\n\n- A fix.\n");
    expect(addEntries(file, [fixed("Another fix.")], "79acbe2")).toBe(
      changelog("## Unreleased\n\n<!-- generated-through: 79acbe2 -->\n\n### Fixed\n\n- A fix.\n- Another fix.\n\n"),
    );
  });

  it("adds to a group in the middle without touching the ones after it", () => {
    const file = changelog("## Unreleased\n\n<!-- generated-through: d71187f -->\n\n### Added\n\n- A.\n\n### Fixed\n\n- B.\n\n");
    expect(addEntries(file, [{ group: "Added", text: "C." }], "79acbe2")).toBe(
      changelog("## Unreleased\n\n<!-- generated-through: 79acbe2 -->\n\n### Added\n\n- A.\n- C.\n\n### Fixed\n\n- B.\n\n"),
    );
  });

  it("ends on the entry's own newline when nothing follows the section", () => {
    const file = changelog("## Unreleased\n\n<!-- generated-through: d71187f -->\n\n### Fixed\n\n- A fix.\n", "");
    expect(addEntries(file, [fixed("Another fix."), { group: "Added", text: "New." }], "79acbe2")).toBe(
      changelog(
        "## Unreleased\n\n<!-- generated-through: 79acbe2 -->\n\n### Fixed\n\n- A fix.\n- Another fix.\n\n### Added\n\n- New.\n",
        "",
      ),
    );
  });
});

describe("finding the Unreleased section", () => {
  it("takes the heading only at the start of a line", () => {
    const file = "# Changelog\n\n1. rename `## Unreleased\n\n## Unreleased\n\n### Fixed\n\n- One.\n\n## 1.0.0\n";
    const found = findSection(file);
    expect(file.slice(found!.start).startsWith("## Unreleased\n\n### Fixed")).toBe(true);
  });

  it("finds none where the words only appear inside a sentence", () => {
    expect(findSection("# Changelog\n\n1. rename `## Unreleased\n\n### Fixed\n\n- One.\n")).toBeNull();
  });
});

describe("resolving the marker to a commit to read from", () => {
  const history = (ancestors: string[], introducedBy: Record<string, string>) => ({
    isAncestor: (sha: string) => ancestors.includes(sha),
    introducedBy: (sha: string) => introducedBy[sha] ?? null,
  });

  it("reads from the marker's own commit while it is part of the history", () => {
    expect(resolveSince("aaa1111", history(["aaa1111"], { aaa1111: "bbb2222" }))).toBe("aaa1111");
  });

  it("reads from the commit that wrote the marker once an amend or a squash erased the one it names", () => {
    expect(resolveSince("aaa1111", history([], { aaa1111: "bbb2222" }))).toBe("bbb2222");
  });

  it("gives up when nothing in the history wrote that marker", () => {
    expect(resolveSince("aaa1111", history([], {}))).toBeNull();
  });
});

describe("reading a commit's Changelog trailers", () => {
  const trailers = "Co-Authored-By: A <a@example.com>\nClaude-Session: https://example.com/s";

  it("reads it from a paragraph of its own above the attribution", () => {
    expect(changelogTrailers(`Body text.\n\nChangelog: Fixed: A thing works.\n\n${trailers}`)).toEqual(["Fixed: A thing works."]);
  });

  it("reads it from the trailer block it shares with the attribution", () => {
    expect(changelogTrailers(`Body text.\n\nChangelog: skip\n${trailers}`)).toEqual(["skip"]);
  });

  it("reads every one of them, in order", () => {
    const body = `Body text.\n\nChangelog: Fixed: One.\nVersion-Steps: 2\nChangelog: Added: Two.\n${trailers}`;
    expect(changelogTrailers(body)).toEqual(["Fixed: One.", "Added: Two."]);
  });

  it("joins an indented line to the trailer above it, and to no other", () => {
    const body = `Changelog: Fixed: A long sentence that goes\n  on here.\nCo-Authored-By: A\n  <a@example.com>`;
    expect(changelogTrailers(body)).toEqual(["Fixed: A long sentence that goes on here."]);
  });

  it("joins a line GitHub wrapped without indenting it, and keeps the trailers after it", () => {
    const body = `Changelog: Fixed: The list keeps its place when you come back from a\ntitle.\nChangelog: Added: Short one.\nVersion-Bump: patch`;
    expect(changelogTrailers(body)).toEqual(["Fixed: The list keeps its place when you come back from a title.", "Added: Short one."]);
  });

  it("reads trailers that stand in paragraphs of their own", () => {
    expect(changelogTrailers(`Body.\n\nChangelog: Fixed: A.\n\nChangelog: Fixed: B.\n\n${trailers}`)).toEqual(["Fixed: A.", "Fixed: B."]);
  });

  it("does not take a rule of dashes under the trailers for part of one", () => {
    expect(changelogTrailers(`Changelog: Fixed: A.\n---------\nCo-Authored-By: A <a@example.com>`)).toEqual(["Fixed: A."]);
  });

  it("ignores a line that only starts with the word inside quoted release notes", () => {
    const quoted = '<li><a\nhref="https://example.com/c"><code>a029133</code></a\nChangelog: Add v2.6.1 to the v2 changelog</li>';
    expect(changelogTrailers(`Bumps the group.\n\n${quoted}\n\n${trailers}`)).toEqual([]);
  });

  it("finds none in a body without one", () => {
    expect(changelogTrailers(`Body text.\n\n${trailers}`)).toEqual([]);
  });
});
