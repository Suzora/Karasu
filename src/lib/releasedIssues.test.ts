import { describe, expect, it } from "vitest";
import { closingComment, releasedIssues } from "../../scripts/released-issues.mjs";

describe("releasedIssues", () => {
  it("finds every issue a Stable's notes link, once each, in order", () => {
    const notes = [
      "- Follow requests ([#121](https://github.com/Suzora/Karasu/issues/121)).",
      "- Cards line up ([#126](https://github.com/Suzora/Karasu/issues/126), [#121](https://github.com/Suzora/Karasu/issues/121)).",
      "- F-Droid builds again ([#128](https://github.com/Suzora/Karasu/issues/128)).",
    ].join("\n");
    expect(releasedIssues(notes, "Suzora/Karasu")).toEqual([121, 126, 128]);
  });

  it("ignores pull requests, other repositories and bare numbers", () => {
    const notes = [
      "- A change (https://github.com/Suzora/Karasu/pull/152).",
      "- Upstream (https://github.com/tauri-apps/tauri/issues/15976).",
      "- Bare #42 and Suzora/Karasu#43 are not links.",
      "- A longer number is not a prefix (https://github.com/Suzora/Karasu/issues/1599).",
    ].join("\n");
    expect(releasedIssues(notes, "Suzora/Karasu")).toEqual([1599]);
  });

  it("returns nothing for notes without a link", () => {
    expect(releasedIssues("### Fixed\n\n- Nothing linked.", "Suzora/Karasu")).toEqual([]);
  });
});

describe("closingComment", () => {
  it("names the release and links it", () => {
    expect(closingComment("v1.86.0", "Suzora/Karasu")).toBe(
      "Released in Karasu 1.86.0: https://github.com/Suzora/Karasu/releases/tag/v1.86.0",
    );
  });
});
