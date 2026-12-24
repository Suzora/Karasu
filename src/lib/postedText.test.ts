import { describe, expect, it } from "vitest";

const SOURCES = Object.values(import.meta.glob("/src/api/**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>).join("\n");

/** Mutations with a free text that stay outside the rules, each with its reason. */
const NOT_POSTED: Record<string, string> = {
  DELETE_CUSTOM_LIST_MUTATION: "names a list in order to take it away",
};

/** Every mutation that declares a plain `String`, which is how a text the user typed reaches AniList. */
const texts = [...SOURCES.matchAll(/export const (\w+) = `\s*mutation \(([^)]*)\)/g)]
  .filter(([, name, args]) => /: String\b/.test(args) && !(name in NOT_POSTED))
  .map(([, name]) => name);

/** The posting rules stand before every text others can read, new or edited. */
describe("a text for AniList", () => {
  it("is found in every mutation that carries one", () => {
    expect(texts.sort()).toEqual([
      "EDIT_ACTIVITY_REPLY_MUTATION",
      "EDIT_TEXT_ACTIVITY_MUTATION",
      "EDIT_THREAD_COMMENT_MUTATION",
      "EDIT_THREAD_MUTATION",
      "SAVE_ACTIVITY_REPLY_MUTATION",
      "SAVE_REVIEW_MUTATION",
      "SAVE_TEXT_ACTIVITY_MUTATION",
      "SAVE_THREAD_COMMENT_MUTATION",
      "SAVE_THREAD_MUTATION",
      "UPDATE_USER_MUTATION",
    ]);
  });

  it.each(texts)("goes out through gqlPost and never past it: %s", (name) => {
    expect(SOURCES).not.toMatch(new RegExp(`\\bgql(?:<(?:(?!\\bgql)[\\s\\S])*?>)?\\(\\s*${name}\\b`));
  });
});
