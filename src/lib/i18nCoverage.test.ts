import { describe, expect, it } from "vitest";
import { audit, flatten, placeholders, uncounted } from "../../scripts/i18n-check.mjs";
import { en } from "@/i18n/en";
import { de } from "@/i18n/de";
import { LANGUAGES } from "@/lib/languages";
import form from "../../.github/ISSUE_TEMPLATE/translation.yml?raw";

/** Every machine-translated language, loaded as the app loads it. */
const LOCALES = import.meta.glob<object>("/src/i18n/locales/*.json", { eager: true, import: "default" });

/** The texts Rust composes, whose plural forms follow the same rules. */
const NATIVE = import.meta.glob<Record<string, string>>("/src/i18n/native/*.json", { eager: true, import: "default" });

const codeOf = (path: string) => path.split("/").pop()!.replace(".json", "");

describe("the translation rules", () => {
  it("reads every kind of placeholder i18next fills", () => {
    expect(placeholders("{{n}} of {{ total }} <1>link</1> $t(a.b)")).toEqual(["<1>", "a.b", "n", "total"]);
  });

  it("refuses an invented key, an empty text and a lost placeholder, and counts the gaps", () => {
    const result = audit(
      { a: { one: "{{n}} file", two: "Hello", x_one: "1 file", x_other: "{{count}} files" } },
      { a: { one: "{{m}} Datei", two: " ", made: "up", x_few: "{{count}} pliki" } },
    );
    expect(result.problems).toEqual(["a.one: placeholders m where English has n", "a.two: empty", "a.made: not an English key"]);
    expect(result.missing).toEqual(["a.x_one", "a.x_other"]);
  });

  it("wants the number in a plural form that covers several, and leaves a form for one title alone", () => {
    const english = { x_one: "1 file", x_other: "{{count}} files" };
    const digit = { x_one: "1 file", x_other: "{{count}} files" };
    const word = { x_one: "this file", x_other: "{{count}} files" };
    expect(uncounted(english, digit, "en")).toEqual([]);
    expect(uncounted(english, digit, "fr")).toEqual(["x_one: no {{count}}, though it also stands for 0"]);
    expect(uncounted(english, word, "fr")).toEqual([]);
    expect(uncounted(english, word, "ru")).toEqual(["x_one: no {{count}}, though it also stands for 21"]);
  });
});

describe("every language", () => {
  it("finds the files the app offers", () => {
    const named = LANGUAGES.map((l) => l.code).filter((code) => code !== "en" && code !== "de");
    expect(Object.keys(LOCALES).map((path) => path.split("/").pop()?.replace(".json", "")).sort()).toEqual(named.sort());
  });

  it("can be picked in the translation issue form", () => {
    const offered = [...form.matchAll(/^ {8}- .* \(([\w-]+)\)$/gm)].map((m) => m[1]);
    expect(offered.sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
  });

  it("holds German to English, whole", () => {
    const { problems, missing } = audit(en, de);
    expect(problems).toEqual([]);
    expect(missing).toEqual([]);
  });

  for (const [path, texts] of Object.entries(LOCALES)) {
    it(`keeps ${path.split("/").pop()} to English's keys and placeholders`, () => {
      expect(audit(en, texts).problems).toEqual([]);
    });

    it(`puts the number in every plural form of ${path.split("/").pop()} that needs it`, () => {
      expect(uncounted(en, texts, codeOf(path))).toEqual([]);
    });
  }

  for (const [path, texts] of Object.entries(NATIVE)) {
    it(`puts the number in every plural form of the native ${path.split("/").pop()} that needs it`, () => {
      expect(uncounted(NATIVE["/src/i18n/native/en.json"], texts, codeOf(path))).toEqual([]);
    });
  }

  it("names no store in the update text, since a store build cannot tell which one it came from", () => {
    const texts = Object.entries({ ...LOCALES, en, de }).map(([path, tree]) => [codeOf(path), flatten(tree)["about.storeUpdates"] ?? ""]);
    expect(texts.filter(([, text]) => /flathub|f-droid|google play/i.test(text)).map(([code]) => code)).toEqual([]);
  });
});
