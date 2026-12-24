import { describe, expect, it } from "vitest";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { covers, POST_RULES_VERSION } from "./postRules";

const LOCALES = import.meta.glob<{ postRules?: Partial<typeof en.postRules> }>("/src/i18n/locales/*.json", { eager: true, import: "default" });

const agreed = { userId: 7, version: POST_RULES_VERSION, agreedAt: 100 };

describe("an agreement to the posting rules", () => {
  it("counts for the account that gave it", () => {
    expect(covers(agreed, 7)).toBe(true);
  });

  it("does not count for another account, for nobody, or for an older wording", () => {
    expect(covers(agreed, 8)).toBe(false);
    expect(covers(agreed, undefined)).toBe(false);
    expect(covers(null, 7)).toBe(false);
    expect(covers(null, undefined)).toBe(false);
    expect(covers({ ...agreed, version: POST_RULES_VERSION - 1 }, 7)).toBe(false);
  });
});

/** Whoever agrees has to be able to read what to, so no line may fall back to English beside translated ones. */
describe("the rules in every language", () => {
  const REGIONAL = ["es-419", "fr-CA", "pt-BR"];
  const all = Object.entries({ ...LOCALES, en, de }).map(([path, texts]) => [path.split("/").pop()!.replace(".json", ""), texts.postRules] as const);

  it.each(all.filter(([code]) => !REGIONAL.includes(code)))("are whole in %s, with one place for the link", (_code, texts) => {
    expect(Object.keys(texts ?? {}).sort()).toEqual(Object.keys(en.postRules).sort());
    expect(texts?.guidelines?.split("%t%")).toHaveLength(2);
  });
});
