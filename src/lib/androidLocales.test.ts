import { describe, expect, it } from "vitest";
import { LANGUAGES } from "./languages";

/** The APK keeps only the languages `localeFilters` names, so the list must follow the app's own. */

const GRADLE = Object.values(
  import.meta.glob("/src-tauri/gen/android/app/build.gradle.kts", { query: "?raw", import: "default", eager: true }),
)[0] as string;

const WIDGET_STRINGS = Object.keys(import.meta.glob("/src-tauri/gen/android/app/src/main/res/values-*/strings_widgets.xml"));

const filters = (): string[] => {
  const block = /localeFilters\s*\+=\s*listOf\(([^)]*)\)/.exec(GRADLE);
  return block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
};

/** The language part of a BCP 47 code or an Android resource qualifier: `pt-BR`, `pt-rBR` and `b+zh+Hans` give pt and zh. */
const language = (code: string): string => code.replace(/^b\+/, "").split(/[-+]/)[0];

describe("the APK's locale filter", () => {
  it("is set at all", () => {
    expect(filters().length).toBeGreaterThan(0);
  });

  it("names every language the app speaks", () => {
    const wanted = new Set(["en", ...LANGUAGES.map((l) => language(l.code))]);
    expect(new Set(filters().map(language))).toEqual(wanted);
  });

  it("names every folder the widgets are translated into by its own qualifier, since a bare language drops a region", () => {
    const kept = new Set(filters());
    const folders = WIDGET_STRINGS.map((p) => /values-([^/]+)\//.exec(p)?.[1] ?? "");
    expect(folders.length).toBeGreaterThan(30);
    for (const folder of folders) expect(kept, folder).toContain(folder);
  });
});
