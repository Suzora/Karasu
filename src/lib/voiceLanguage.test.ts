import { describe, expect, it } from "vitest";
import { languageLabel, parseVoiceLanguage, voiceChoices } from "./voiceLanguage";

/** AniList names languages in English and takes an enum; the picker speaks the interface's language. */
describe("voice languages", () => {
  it("spells AniList's English name in the interface language, and passes on one it does not know", () => {
    expect(languageLabel("Japanese", "de")).toBe("Japanisch");
    expect(languageLabel("German", "en")).toBe("German");
    expect(languageLabel("Klingon", "de")).toBe("Klingon");
  });

  it("offers what the title has, Japanese first, once each and only what can be asked for", () => {
    expect(voiceChoices(["German", "Japanese", "German", "Thai", "English"], "JAPANESE")).toEqual(["JAPANESE", "ENGLISH", "GERMAN"]);
  });

  it("keeps the remembered choice in the list when this title lacks it", () => {
    expect(voiceChoices(["Japanese"], "FRENCH")).toEqual(["JAPANESE", "FRENCH"]);
  });

  it("offers nothing where AniList names no voice at all", () => {
    expect(voiceChoices([], "GERMAN")).toEqual([]);
  });

  it("reads a stored choice and falls back to Japanese", () => {
    expect(parseVoiceLanguage("GERMAN")).toBe("GERMAN");
    expect(parseVoiceLanguage("nope")).toBe("JAPANESE");
    expect(parseVoiceLanguage(null)).toBe("JAPANESE");
  });
});
