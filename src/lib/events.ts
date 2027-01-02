/** Which occasion a day is, in the reader's own time zone: the one place that knows the dates. */

export const EVENTS = [
  "newYear", "lunarNewYear", "valentines", "hinamatsuri", "womenDay", "whiteDay", "stPatrick", "holi", "easter", "eid", "aprilFools",
  "earthDay", "goldenWeek", "childrensDay", "musicDay", "tanabata", "friendshipDay", "catDay", "obon", "midAutumn", "animeDay", "diwali",
  "halloween", "diaDeMuertos", "thanksgiving", "hanukkah", "nicholas", "christmasEve", "christmas", "betweenYears", "newYearsEve", "birthday",
] as const;
export type EventId = (typeof EVENTS)[number];

/** A birthday as it is asked for: a day and a month, never a year. */
export interface Birthday {
  month: number;
  day: number;
}

/** How many days a month may hold in a birthday, 29 for February. */
export const daysIn = (month: number): number => new Date(2024, month, 0).getDate();

/** Reads a stored `M-D`, or null for anything that is no day of any year. */
export function parseBirthday(raw: string | null): Birthday | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(raw ?? "");
  if (!m) return null;
  const [month, day] = [Number(m[1]), Number(m[2])];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(month) ? { month, day } : null;
}

/** Days no feast that moves may take, as `MM-DD`. */
const FIRST: Partial<Record<EventId, string[]>> = {
  newYear: ["01-01", "01-02"],
  christmasEve: ["12-24"],
  christmas: ["12-25", "12-26"],
  newYearsEve: ["12-31"],
};

const FIXED: Partial<Record<EventId, string[]>> = {
  valentines: ["02-14"],
  hinamatsuri: ["03-03"],
  womenDay: ["03-08"],
  whiteDay: ["03-14"],
  stPatrick: ["03-17"],
  aprilFools: ["04-01"],
  earthDay: ["04-22"],
  goldenWeek: ["04-29", "05-03", "05-04"],
  childrensDay: ["05-05"],
  musicDay: ["06-21"],
  tanabata: ["07-07"],
  friendshipDay: ["07-30"],
  catDay: ["08-08"],
  obon: ["08-13", "08-14", "08-15"],
  animeDay: ["10-22"],
  halloween: ["10-31"],
  diaDeMuertos: ["11-01", "11-02"],
  nicholas: ["12-06"],
  betweenYears: ["12-27", "12-28", "12-29", "12-30"],
};

/** Feasts a lunar calendar moves, in the order they win a shared day; a year outside the table has none of them. */
const LUNAR: Partial<Record<EventId, string[]>> = {
  // The first day by calculation and the next one, since the moon is sighted a day apart from place to place.
  eid: [
    "2027-03-09", "2027-03-10", "2028-02-26", "2028-02-27", "2029-02-14", "2029-02-15", "2030-02-04", "2030-02-05",
    "2031-01-24", "2031-01-25", "2032-01-14", "2032-01-15", "2033-01-03", "2033-01-04", "2033-12-23", "2034-12-12",
    "2034-12-13", "2035-12-01", "2035-12-02", "2036-11-19", "2036-11-20", "2037-11-09", "2037-11-10", "2038-10-29", "2038-10-30",
  ],
  // The first evening and its day, or two later days of the eight where Christmas holds those.
  hanukkah: [
    "2027-12-27", "2027-12-28", "2028-12-12", "2028-12-13", "2029-12-01", "2029-12-02", "2030-12-20", "2030-12-21",
    "2031-12-09", "2031-12-10", "2032-11-27", "2032-11-28", "2033-12-16", "2033-12-17", "2034-12-06", "2034-12-07",
    "2035-12-27", "2035-12-28", "2036-12-13", "2036-12-14", "2037-12-02", "2037-12-03", "2038-12-21", "2038-12-22",
  ],
  diwali: [
    "2027-10-29", "2028-10-17", "2029-11-05", "2030-10-26", "2031-11-14", "2032-11-02", "2033-10-22", "2034-11-10",
    "2035-10-30", "2036-10-18", "2036-10-19", "2037-11-07", "2038-10-27",
  ],
  holi: [
    "2027-03-22", "2027-03-23", "2028-03-11", "2029-03-01", "2030-03-20", "2031-03-09", "2032-03-27", "2033-03-16",
    "2034-03-05", "2035-03-24", "2036-03-12", "2037-03-02", "2038-03-21",
  ],
  lunarNewYear: [
    "2027-02-06", "2027-02-07", "2028-01-26", "2028-01-27", "2029-02-13", "2029-02-14", "2030-02-03", "2030-02-04",
    "2031-01-23", "2031-01-24", "2032-02-11", "2032-02-12", "2033-01-31", "2033-02-01", "2034-02-19", "2034-02-20",
    "2035-02-08", "2035-02-09", "2036-01-28", "2036-01-29", "2037-02-15", "2037-02-16", "2038-02-04", "2038-02-05",
  ],
  midAutumn: [
    "2027-09-15", "2028-10-03", "2029-09-22", "2030-09-12", "2031-10-01", "2032-09-19", "2033-09-08", "2034-09-27",
    "2035-09-16", "2036-10-04", "2037-09-24", "2038-09-13",
  ],
};

const two = (n: number) => String(n).padStart(2, "0");
const mmdd = (d: Date) => `${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const isLeap = (year: number) => new Date(year, 1, 29).getDate() === 29;

/** Easter Sunday of a year in the Gregorian calendar. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/** The fourth Thursday of November. */
export function thanksgivingOf(year: number): Date {
  const first = new Date(year, 10, 1).getDay();
  return new Date(year, 10, 1 + ((4 - first + 7) % 7) + 21);
}

/** Whether `date` is the birthday; one on a leap day is kept a day earlier in the years without it. */
export function isBirthday(date: Date, birthday: Birthday | null): boolean {
  if (!birthday) return false;
  const moved = birthday.month === 2 && birthday.day === 29 && !isLeap(date.getFullYear());
  return date.getMonth() + 1 === birthday.month && date.getDate() === (moved ? 28 : birthday.day);
}

const holding = (table: Partial<Record<EventId, string[]>>, day: string): EventId | undefined =>
  EVENTS.find((id) => table[id]?.includes(day));

/** The one occasion of a day, or null: the birthday first, the turn of the year and Christmas next, then what moves. */
export function eventOn(date: Date, birthday: Birthday | null): EventId | null {
  if (isBirthday(date, birthday)) return "birthday";
  const year = date.getFullYear();
  const day = mmdd(date);
  const first = holding(FIRST, day);
  if (first) return first;
  const full = `${year}-${day}`;
  for (const [id, days] of Object.entries(LUNAR)) if (days.includes(full)) return id as EventId;
  const easter = easterSunday(year);
  const monday = new Date(year, easter.getMonth(), easter.getDate() + 1);
  if (day === mmdd(easter) || day === mmdd(monday)) return "easter";
  if (day === mmdd(thanksgivingOf(year))) return "thanksgiving";
  return holding(FIXED, day) ?? null;
}
