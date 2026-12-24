/** The time zones offered for an AniList account, under the names the IANA list uses today. */

/** Zones whose first name browsers still answer with; AniList is asked for the one that replaced it. */
const RENAMED: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Coral_Harbour": "America/Atikokan",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

const current = (name: string) => RENAMED[name] ?? name;

/** What this browser knows: every zone, or none where it cannot list them, and the one the device is set to. */
export function deviceZones(): { all: string[]; own: string | null } {
  const intl = Intl as { supportedValuesOf?: (key: "timeZone") => string[] };
  return {
    all: intl.supportedValuesOf?.("timeZone") ?? [],
    own: new Intl.DateTimeFormat().resolvedOptions().timeZone || null,
  };
}

/** The choices in order: the device's own zone, then all by name; the saved one is always among them. */
export function timeZoneChoices(zones: { all: readonly string[]; own: string | null }, saved: string | null): string[] {
  const all = new Set([...zones.all.map(current), "UTC"]);
  if (saved) all.add(saved);
  const own = zones.own ? [current(zones.own)] : [];
  return [...new Set([...own, ...[...all].sort()])];
}

/** A zone as it is read: "America/New York". */
export const zoneLabel = (name: string) => name.replace(/_/g, " ");
