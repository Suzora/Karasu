import { beforeEach, describe, expect, it, vi } from "vitest";

// The real module this time, so what a start reads from storage is what gets checked.
vi.unmock("react-i18next");

import i18n, { getLanguageSetting, restoreLanguage } from "./index";

describe("restoreLanguage", () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage("en");
  });

  it("keeps the backup's language for the next start and shows it at once", async () => {
    await restoreLanguage("de");
    expect(getLanguageSetting()).toBe("de");
    expect(i18n.language).toBe("de");
  });

  it("goes on following the system where that gives the same language", async () => {
    await restoreLanguage("en");
    expect(getLanguageSetting()).toBe("system");
  });

  it("leaves the choice alone for a backup that names no language Karasu has", async () => {
    localStorage.setItem("karasu-lang", "de");
    await restoreLanguage(null);
    await restoreLanguage("tlh");
    expect(getLanguageSetting()).toBe("de");
  });
});
