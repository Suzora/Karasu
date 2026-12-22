import { describe, expect, it } from "vitest";
import { LANGUAGES } from "./languages";

/** The store texts per locale; F-Droid cuts or refuses what runs past its limits, so they are held here instead. */
const FILES = import.meta.glob("/fastlane/metadata/android/*/*.txt", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const MANIFEST = import.meta.glob("/src-tauri/gen/android/app/src/main/AndroidManifest.xml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** The first word of the widget paragraph, by how many widgets there are. */
const COUNT_WORDS: Record<string, Record<number, string>> = {
  "en-US": { 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten" },
  "de-DE": { 4: "Vier", 5: "Fünf", 6: "Sechs", 7: "Sieben", 8: "Acht", 9: "Neun", 10: "Zehn" },
};

const LIMITS: Record<string, number> = { "title.txt": 50, "short_description.txt": 80, "full_description.txt": 4000 };

describe("the store listing", () => {
  it("keeps every text inside F-Droid's limits", () => {
    const over = Object.entries(FILES)
      .map(([path, text]) => [path, text, LIMITS[path.split("/").pop() ?? ""]] as const)
      .filter(([, text, limit]) => limit !== undefined && [...text.trim()].length > limit)
      .map(([path]) => path);
    expect(over).toEqual([]);
  });

  it("writes every listed locale whole, and only for a language Karasu speaks", () => {
    const known = new Set(LANGUAGES.map((l) => l.fastlane));
    const locales = new Set(Object.keys(FILES).map((p) => p.split("/")[4]));
    expect([...locales].filter((l) => !known.has(l))).toEqual([]);
    for (const locale of locales) {
      for (const name of Object.keys(LIMITS)) expect(FILES[`/fastlane/metadata/android/${locale}/${name}`], `${locale}/${name}`).toBeTruthy();
    }
  });

  it("names as many widgets as the Android app has", () => {
    const widgets = Object.values(MANIFEST).join("").match(/android:name="android\.appwidget\.provider"/g)?.length ?? 0;
    expect(widgets).toBeGreaterThan(0);
    for (const [locale, words] of Object.entries(COUNT_WORDS)) {
      const paragraph = FILES[`/fastlane/metadata/android/${locale}/full_description.txt`].split("\n").find((l) => /widgets/i.test(l));
      expect(paragraph?.split(" ")[0], locale).toBe(words[widgets]);
    }
  });
});
