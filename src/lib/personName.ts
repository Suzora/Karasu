/** How a staff member's or a character's name is spelt, after the account's own choice on AniList. */
import { needsJapaneseFace } from "@/lib/titleLanguage";

export const STAFF_LANGUAGES = ["ROMAJI_WESTERN", "ROMAJI", "NATIVE"] as const;
export type StaffLanguage = (typeof STAFF_LANGUAGES)[number];

/** The fields every query asks of a name, so a changed choice re-spells what is already loaded. */
export const PERSON_NAME = "first middle last full native";

export interface PersonNameParts {
  first?: string | null;
  middle?: string | null;
  last?: string | null;
  full: string | null;
  native?: string | null;
}

/** AniList's default, which also stands for a viewer cached before the choice was read. */
const DEFAULT_STAFF_LANGUAGE: StaffLanguage = "ROMAJI_WESTERN";

export function parseStaffLanguage(raw: unknown): StaffLanguage {
  return (STAFF_LANGUAGES as readonly unknown[]).includes(raw) ? (raw as StaffLanguage) : DEFAULT_STAFF_LANGUAGE;
}

const clean = (s: string | null | undefined): string | null => s?.trim() || null;

/** Whether the native spelling puts the family name first; a foreign name in katakana keeps its order around a dot. */
const familyFirst = (native: string | null): boolean => !!native && needsJapaneseFace(native) && !/[・=＝]/.test(native);

/** The name in the chosen spelling, else the next one AniList has; null when it has none. */
export function pickPersonName(name: PersonNameParts | null | undefined, lang: StaffLanguage): string | null {
  const full = clean(name?.full);
  const native = clean(name?.native);
  if (lang === "NATIVE") return native ?? full;
  const [first, middle, last] = [clean(name?.first), clean(name?.middle), clean(name?.last)];
  if (lang === "ROMAJI" && first && last && familyFirst(native)) return [last, first, middle].filter(Boolean).join(" ");
  return full ?? native;
}

/** The line under a shown name: the native spelling unless that is the one shown, else the full one. */
export function secondPersonName(name: PersonNameParts | null | undefined, main: string | null): string | null {
  return [clean(name?.native), clean(name?.full)].find((n) => n && n !== main) ?? null;
}

let active: StaffLanguage = DEFAULT_STAFF_LANGUAGE;

/** Kept current by the auth store, which moves it with the viewer. */
export function setActiveStaffLanguage(lang: StaffLanguage): void {
  active = lang;
}

/** The name as the account wants names spelt; null when AniList has none. */
export const personName = (name: PersonNameParts | null | undefined): string | null => pickPersonName(name, active);
