import { describe, expect, it } from "vitest";
import { deviceZones, timeZoneChoices, zoneLabel } from "./timeZones";

describe("timeZoneChoices", () => {
  it("starts with the device's own zone and lists the rest by name, each once", () => {
    const zones = { all: ["Asia/Tokyo", "Europe/Berlin", "America/New_York"], own: "Europe/Berlin" };
    expect(timeZoneChoices(zones, null)).toEqual(["Europe/Berlin", "America/New_York", "Asia/Tokyo", "UTC"]);
  });

  it("offers a renamed zone under today's name alone", () => {
    const zones = { all: ["Asia/Calcutta", "Asia/Kolkata", "Europe/Kiev"], own: "Asia/Calcutta" };
    expect(timeZoneChoices(zones, null)).toEqual(["Asia/Kolkata", "Europe/Kyiv", "UTC"]);
  });

  it("keeps the saved zone as AniList spells it, even where the browser lists none", () => {
    expect(timeZoneChoices({ all: [], own: null }, "Asia/Calcutta")).toEqual(["Asia/Calcutta", "UTC"]);
  });

  it("names only zones this engine can compute with", () => {
    const names = timeZoneChoices(deviceZones(), null);
    expect(names.length).toBeGreaterThan(400);
    for (const timeZone of names) expect(() => new Intl.DateTimeFormat("en", { timeZone })).not.toThrow();
  });
});

it("reads a zone without underscores", () => {
  expect(zoneLabel("America/Argentina/Buenos_Aires")).toBe("America/Argentina/Buenos Aires");
});
