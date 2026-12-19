/** The languages AniList's `StaffLanguage` can be asked for, in the order the picker lists them. */
export const VOICE_LANGUAGES = [
  "JAPANESE",
  "ENGLISH",
  "GERMAN",
  "FRENCH",
  "SPANISH",
  "ITALIAN",
  "PORTUGUESE",
  "KOREAN",
  "HEBREW",
  "HUNGARIAN",
] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

/** AniList's English language names as BCP 47 codes, for voices and for links alike. */
const CODES: Record<string, string> = {
  japanese: "ja",
  english: "en",
  german: "de",
  french: "fr",
  spanish: "es",
  italian: "it",
  portuguese: "pt",
  korean: "ko",
  hebrew: "he",
  hungarian: "hu",
  chinese: "zh",
  thai: "th",
  indonesian: "id",
  vietnamese: "vi",
  arabic: "ar",
  russian: "ru",
  polish: "pl",
  turkish: "tr",
};

/** A language AniList names in English, spelt in the interface's language; an unknown one stays as it came. */
export function languageLabel(name: string, locale: string): string {
  const code = CODES[name.toLowerCase()];
  if (!code) return name;
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? name;
  } catch {
    return name;
  }
}

/** What the picker offers: the languages this title has plus the remembered one, or nothing without any voice. */
export function voiceChoices(named: readonly string[], chosen: VoiceLanguage): VoiceLanguage[] {
  if (named.length === 0) return [];
  const has = new Set(named.map((n) => n.toUpperCase()));
  return VOICE_LANGUAGES.filter((l) => l === chosen || has.has(l));
}

const KEY = "karasu-voice-language";

export function parseVoiceLanguage(stored: string | null): VoiceLanguage {
  return VOICE_LANGUAGES.find((l) => l === stored) ?? "JAPANESE";
}

export function storedVoiceLanguage(): VoiceLanguage {
  try {
    return parseVoiceLanguage(localStorage.getItem(KEY));
  } catch {
    return "JAPANESE";
  }
}

export function storeVoiceLanguage(language: VoiceLanguage): void {
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // Without storage the choice lasts for this visit only.
  }
}
