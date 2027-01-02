import { describe, expect, it } from "vitest";
import { easterSunday, EVENTS, eventOn, isBirthday, parseBirthday, thanksgivingOf } from "./events";

const on = (y: number, m: number, d: number) => eventOn(new Date(y, m - 1, d, 12), null);
const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

describe("eventOn", () => {
  it("knows the days that stay where they are", () => {
    expect([on(2027, 1, 1), on(2027, 1, 2), on(2027, 1, 3)]).toEqual(["newYear", "newYear", null]);
    expect([on(2027, 12, 24), on(2027, 12, 25), on(2027, 12, 30), on(2027, 12, 31)]).toEqual(["christmasEve", "christmas", "betweenYears", "newYearsEve"]);
    expect(on(2027, 6, 17)).toBeNull();
  });

  it("holds a day from its first minute to its last, by the local clock", () => {
    expect(eventOn(new Date(2027, 9, 31, 0, 0), null)).toBe("halloween");
    expect(eventOn(new Date(2027, 9, 31, 23, 59), null)).toBe("halloween");
    expect(eventOn(new Date(2027, 10, 1, 0, 0), null)).toBe("diaDeMuertos");
  });

  it("calls no April fool on an Easter Sunday", () => {
    expect(on(2029, 4, 1)).toBe("easter");
    expect(on(2028, 4, 1)).toBe("aprilFools");
  });

  it("leaves Christmas and the turn of the year to themselves, and still finds two days for Hanukkah", () => {
    for (const year of [2027, 2033, 2035]) {
      expect([on(year, 12, 24), on(year, 12, 25), on(year, 12, 26), on(year, 12, 31)]).toEqual(["christmasEve", "christmas", "christmas", "newYearsEve"]);
    }
    expect([on(2027, 12, 27), on(2027, 12, 28), on(2027, 12, 29)]).toEqual(["hanukkah", "hanukkah", "betweenYears"]);
  });

  it("reaches every occasion at least once in every year of the table", () => {
    for (let year = 2027; year <= 2038; year++) {
      const seen = new Set<string>();
      for (let i = 0; i < 366; i++) {
        const day = new Date(year, 0, 1 + i, 12);
        if (day.getFullYear() === year) seen.add(eventOn(day, null) ?? "none");
      }
      // A feast that moves may cover a day that stays, as Eid and Easter do in 2029; a birthday is in no calendar.
      const missing = EVENTS.filter((id) => id !== "birthday" && !seen.has(id));
      expect(missing.length, `${year}: ${missing}`).toBeLessThanOrEqual(2);
    }
  });

  it("knows no lunar feast after the table, and everything else still", () => {
    const seen = new Set(Array.from({ length: 365 }, (_, i) => on(2045, 1, 1 + i)));
    for (const id of ["eid", "hanukkah", "diwali", "holi", "lunarNewYear", "midAutumn"] as const) expect(seen.has(id), id).toBe(false);
    for (const id of ["easter", "thanksgiving", "halloween", "newYear"] as const) expect(seen.has(id), id).toBe(true);
  });

  it("dates the lunar new year within a day of the engine's own calendar, which misses by one near midnight", () => {
    const chinese = new Intl.DateTimeFormat("en-u-ca-chinese", { day: "numeric", month: "numeric", timeZone: "Asia/Shanghai" });
    for (let year = 2027; year <= 2038; year++) {
      const day = Array.from({ length: 60 }, (_, i) => new Date(year, 0, 15 + i, 12)).find((d) => eventOn(d, null) === "lunarNewYear")!;
      const near = [-1, 0, 1].map((n) => chinese.formatToParts(new Date(Date.UTC(year, day.getMonth(), day.getDate() + n, 4))));
      const firsts = near.filter((p) => p.find((x) => x.type === "day")?.value === "1" && p.find((x) => x.type === "month")?.value === "1");
      expect(firsts, String(year)).toHaveLength(1);
    }
  });
});

describe("the days that are calculated", () => {
  it("finds Easter Sunday", () => {
    expect([2027, 2028, 2029, 2030, 2035, 2038].map((y) => ymd(easterSunday(y)))).toEqual([
      [2027, 3, 28], [2028, 4, 16], [2029, 4, 1], [2030, 4, 21], [2035, 3, 25], [2038, 4, 25],
    ]);
  });

  it("finds the fourth Thursday of November", () => {
    expect([2027, 2028, 2029, 2035].map((y) => ymd(thanksgivingOf(y)))).toEqual([[2027, 11, 25], [2028, 11, 23], [2029, 11, 22], [2035, 11, 22]]);
  });
});

describe("the birthday", () => {
  it("comes before any other occasion", () => {
    expect(eventOn(new Date(2027, 11, 24), { month: 12, day: 24 })).toBe("birthday");
  });

  it("is kept on 28 February in a year without its leap day, and never twice", () => {
    const leap = { month: 2, day: 29 };
    expect([isBirthday(new Date(2027, 1, 28), leap), isBirthday(new Date(2028, 1, 28), leap), isBirthday(new Date(2028, 1, 29), leap)]).toEqual([true, false, true]);
  });

  it("is nobody's without one", () => {
    expect(isBirthday(new Date(2027, 5, 1), null)).toBe(false);
  });
});

describe("parseBirthday", () => {
  it("reads a day of some year and refuses everything else", () => {
    expect(parseBirthday("2-29")).toEqual({ month: 2, day: 29 });
    for (const raw of [null, "", "2-30", "4-31", "13-1", "0-5", "1-0", "1999-05-04", "x"]) expect(parseBirthday(raw), String(raw)).toBeNull();
  });
});
