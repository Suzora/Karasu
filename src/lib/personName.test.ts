import { afterEach, describe, expect, it } from "vitest";
import { parseStaffLanguage, personName, pickPersonName, secondPersonName, setActiveStaffLanguage } from "./personName";

const ishigami = { first: "Shizuka", middle: null, last: "Ishigami", full: "Shizuka Ishigami", native: "石上静香" };
const eren = { first: "Eren", middle: null, last: "Yeager", full: "Eren Yeager", native: "エレン・イェーガー" };
const mcglynn = { first: "Mary Elizabeth", middle: null, last: "McGlynn", full: "Mary Elizabeth McGlynn", native: null };
const frieren = { first: "Frieren", middle: null, last: null, full: "Frieren", native: "フリーレン" };

describe("pickPersonName", () => {
  it("keeps AniList's own full name in Western order", () => {
    expect(pickPersonName(ishigami, "ROMAJI_WESTERN")).toBe("Shizuka Ishigami");
  });

  it("puts the family name first in Japanese order", () => {
    expect(pickPersonName(ishigami, "ROMAJI")).toBe("Ishigami Shizuka");
  });

  it("leaves a name in its order when the person's own language writes it that way", () => {
    expect(pickPersonName(eren, "ROMAJI")).toBe("Eren Yeager");
    expect(pickPersonName(mcglynn, "ROMAJI")).toBe("Mary Elizabeth McGlynn");
    expect(pickPersonName(frieren, "ROMAJI")).toBe("Frieren");
  });

  it("shows the native script, and the full name where AniList has none", () => {
    expect(pickPersonName(ishigami, "NATIVE")).toBe("石上静香");
    expect(pickPersonName(mcglynn, "NATIVE")).toBe("Mary Elizabeth McGlynn");
    expect(pickPersonName({ ...ishigami, native: "  " }, "NATIVE")).toBe("Shizuka Ishigami");
  });

  it("falls back to the native name when nothing else is there, and to null for no name", () => {
    expect(pickPersonName({ full: null, native: "石上静香" }, "ROMAJI_WESTERN")).toBe("石上静香");
    expect(pickPersonName({ full: null }, "NATIVE")).toBeNull();
    expect(pickPersonName(null, "NATIVE")).toBeNull();
  });
});

describe("secondPersonName", () => {
  it("is the native name, or the full one when the native is already shown", () => {
    expect(secondPersonName(ishigami, "Ishigami Shizuka")).toBe("石上静香");
    expect(secondPersonName(ishigami, "石上静香")).toBe("Shizuka Ishigami");
    expect(secondPersonName(mcglynn, "Mary Elizabeth McGlynn")).toBeNull();
  });
});

describe("the active language", () => {
  afterEach(() => setActiveStaffLanguage("ROMAJI_WESTERN"));

  it("spells a name the way the account asks", () => {
    expect(personName(ishigami)).toBe("Shizuka Ishigami");
    setActiveStaffLanguage("NATIVE");
    expect(personName(ishigami)).toBe("石上静香");
  });

  it("reads an unknown or missing choice as Western order", () => {
    expect(parseStaffLanguage("KLINGON")).toBe("ROMAJI_WESTERN");
    expect(parseStaffLanguage(undefined)).toBe("ROMAJI_WESTERN");
    expect(parseStaffLanguage("ROMAJI")).toBe("ROMAJI");
  });
});
