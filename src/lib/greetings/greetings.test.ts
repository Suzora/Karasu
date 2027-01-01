import { describe, expect, it } from "vitest";
import { EVENTS, eventOn } from "@/lib/events";
import de from "./de";
import en from "./en";
import { allLines, candidates, eventLines, fillGreeting, pickGreeting, RECENT_SIZE, withoutName, type GreetingFacts } from "./pick";
import { CATEGORIES, NEED_FIELDS, type Catalogue, type DayWindow, type EventCatalogue, type GreetingLine } from "./types";

const options = (l: GreetingLine) => ({ ...l, text: undefined });
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

const facts: GreetingFacts = {
  airingToday: { title: "A Fairly Long Anime Title", at: 0 },
  behind: { title: "A Fairly Long Anime Title", n: 12 },
  nearlyDone: { title: "A Fairly Long Anime Title", n: 3 },
  lastOne: { title: "A Fairly Long Anime Title" },
  week: 24,
  listEmpty: false,
  completed: 1250,
  manga: "A Fairly Long Manga Title",
  awayDays: 14,
};

/** The machine-translated catalogues, held to every rule the two written ones are. */
const LOCALES = Object.entries(
  import.meta.glob<{ default: Catalogue }>("./locales/*.ts", { eager: true }),
).map(([file, mod]) => [file.slice("./locales/".length, -3), mod.default] as [string, Catalogue]);

describe.each([
  ["de", de],
  ["en", en],
  ...LOCALES,
])("the %s catalogue", (_, catalogue) => {
  it("has twenty lines in each of the thirty categories, and three in the one a new season keeps", () => {
    expect(Object.keys(catalogue).sort()).toEqual([...CATEGORIES].sort());
    for (const cat of CATEGORIES) expect(catalogue[cat], cat).toHaveLength(cat === "j" ? 3 : 20);
  });

  it("uses only the placeholders its needs provide", () => {
    for (const l of allLines(catalogue)) {
      const allowed = new Set(["name", ...(l.need ?? []).flatMap((n) => NEED_FIELDS[n])]);
      for (const p of placeholders(l.text)) expect(allowed.has(p), `${l.id}: {${p}}`).toBe(true);
    }
  });

  it("names at most one title per line", () => {
    const titled = ["airingToday", "behind", "nearlyDone", "lastOne"];
    for (const l of allLines(catalogue)) expect((l.need ?? []).filter((n) => titled.includes(n)).length, l.id).toBeLessThanOrEqual(1);
  });

  it("stays short enough for the banner once filled", () => {
    const ctx = { now: new Date(2026, 0, 1, 9), named: true, facts };
    for (const l of allLines(catalogue)) {
      const text = fillGreeting(l, ctx, "Abcdefghijklmnop", () => "16h 34m");
      expect(text.length, `${l.id}: ${text}`).toBeLessThanOrEqual(84);
      expect(text, l.id).not.toMatch(/\{|\}/);
    }
  });

  it("reads cleanly without a name wherever a line is not marked named", () => {
    for (const l of allLines(catalogue)) {
      if (l.named) continue;
      const plain = withoutName(l.text);
      expect(plain, `${l.id}: ${l.text}`).not.toBeNull();
      expect(plain, l.id).not.toMatch(/ {2}|,[.!?]| [.!?,]|^[,\s]/);
    }
  });

  it("offers every part of the day at least forty lines with no data and no name", () => {
    const empty: GreetingFacts = { week: 0, listEmpty: true, completed: 0, awayDays: 0 };
    const hours: Record<DayWindow, number> = { night: 2, early: 6, morning: 9, noon: 12, afternoon: 15, evening: 19, late: 23 };
    for (const [window, hour] of Object.entries(hours)) {
      const pool = candidates(allLines(catalogue), { now: new Date(2026, 5, 17, hour), named: false, facts: empty });
      expect(pool.length, window).toBeGreaterThanOrEqual(40);
    }
  });
});

describe("the two catalogues", () => {
  it("match line for line in everything but the words", () => {
    const d = allLines(de);
    const e = allLines(en);
    expect(e.map((l) => l.id)).toEqual(d.map((l) => l.id));
    d.forEach((l, i) => expect(options(e[i]), l.id).toEqual(options(l)));
  });

  it.each(LOCALES)("%s matches English line for line, placeholders included", (_, catalogue) => {
    const e = allLines(en);
    const t = allLines(catalogue);
    expect(t.map((l) => l.id)).toEqual(e.map((l) => l.id));
    e.forEach((l, i) => {
      expect(options(t[i]), l.id).toEqual(options(l));
      expect(placeholders(t[i].text).sort(), l.id).toEqual(placeholders(l.text).sort());
    });
  });

  it("use the same placeholders in each pair", () => {
    const d = allLines(de);
    const e = allLines(en);
    d.forEach((l, i) => expect(placeholders(e[i].text).sort(), l.id).toEqual(placeholders(l.text).sort()));
  });
});

const EVENT_TEXTS = Object.entries(import.meta.glob<EventCatalogue>("./events/*.json", { eager: true, import: "default" })).map(
  ([file, catalogue]) => [file.slice("./events/".length, -5), catalogue] as [string, EventCatalogue],
);
const english = EVENT_TEXTS.find(([code]) => code === "en")![1];

describe("the festive greetings", () => {
  it("exist in every language that greets in its own words", () => {
    expect(EVENT_TEXTS.map(([code]) => code).sort()).toEqual(["de", "en", ...LOCALES.map(([code]) => code)].sort());
  });

  describe.each(EVENT_TEXTS)("in %s", (_, catalogue) => {
    it("have eight lines for every occasion, twelve for a birthday, and none twice", () => {
      expect(Object.keys(catalogue)).toEqual([...EVENTS]);
      for (const event of EVENTS) expect(new Set(catalogue[event]).size, event).toBe(event === "birthday" ? 12 : 8);
    });

    it("name the reader once, hold no other placeholder and fit the banner", () => {
      for (const event of EVENTS) {
        for (const { id, text } of eventLines(catalogue, event)) {
          expect(placeholders(text), id).toEqual(["name"]);
          expect(text.replace("{name}", "Abcdefghijklmnop").length, `${id}: ${text}`).toBeLessThanOrEqual(84);
        }
      }
    });

    it("read cleanly without a name wherever English does, which is six of eight at least", () => {
      for (const event of EVENTS) {
        const plain = catalogue[event].map(withoutName);
        expect(plain.filter((p) => p !== null).length, event).toBeGreaterThanOrEqual(6);
        plain.forEach((p, i) => {
          if (p === null) expect(withoutName(english[event][i]), `${event}${i + 1}`).toBeNull();
          else expect(p, `${event}${i + 1}`).not.toMatch(/ {2}|,[.!?]| [.!,]|^[,\s]/);
        });
      }
    });
  });

  it("are the only ones on a festive day, whatever the hour, and never come twice in a row", () => {
    const empty: GreetingFacts = { week: 0, listEmpty: true, completed: 0, awayDays: 0 };
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 365; i++) {
      for (const named of [true, false]) {
        const now = new Date(2027, 0, 1 + i, (i * 7) % 24);
        const event = eventOn(now, { month: 6, day: 1 });
        if (!event) continue;
        let recent: string[] = [];
        for (let visit = 0; visit < 40; visit++) {
          const pool = candidates(eventLines(english, event), { now, named, facts: empty });
          const picked = pickGreeting(pool, recent, rand)!;
          expect(picked.id.startsWith(event), `${event}: ${picked.id}`).toBe(true);
          expect(picked.id).not.toBe(recent[0]);
          recent = [picked.id, ...recent.filter((id) => id !== picked.id)].slice(0, RECENT_SIZE);
        }
      }
    }
  });
});
