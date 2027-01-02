#!/usr/bin/env node
// Renders the real app, shell included, over a mocked backend: screenshots, comparison boards, motion clips, pixel hashes.
//
//   node scripts/screens.mjs shoot [--only d3-detail,p1-liste] [--styles ,a,b] [--themes dark,light,hc-dark,hc-light]
//   node scripts/screens.mjs board scripts/screens/.out/boards/spec.json
//   node scripts/screens.mjs clip [--styles ,a]           one webm per style, then all of them side by side
//   node scripts/screens.mjs hash [--out scripts/screens/.out/before.json]   still frames at a fixed clock, one sha256 each
//   node scripts/screens.mjs hash --compare scripts/screens/.out/before.json exit 1 when any screen's pixels changed
//   node scripts/screens.mjs overflow [--only p2-detail]   exit 1 when <main> or a scroller in it scrolls sideways
//   node scripts/screens.mjs a11y [--only d2-liste] [--themes dark,light]   axe over the laid-out page, contrast included
//   node scripts/screens.mjs site [--only site-desktop-overview]   the website's set into site/captures
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(here);
const DIR = path.join(here, "screens");
const CACHE = path.join(DIR, ".cache");
const OUT = path.join(DIR, ".out");
const BASE = `http://localhost:${process.env.SCREENS_PORT ?? 5198}/scripts/screens/index.html`;
const CHROMIUM = process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";
/** The clock every still is taken at, so countdowns and dates render the same on every run. */
const CLOCK = new Date("2026-09-25T10:00:00Z");

const [command, ...rest] = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = rest.indexOf(name);
  return i === -1 ? fallback : rest[i + 1];
};
const list = (name, fallback) => flag(name, fallback).split(",");

/** Each screen: a route, a viewport, and what to do before the picture; the ids name the files. */
const toCard = (title) => (p) =>
  p.evaluate((t) => {
    const heading = [...document.querySelectorAll("h2, h3")].find((h) => h.textContent?.trim() === t);
    (heading?.closest(".rounded-panel") ?? heading)?.scrollIntoView({ block: "start" });
  }, title);
/** Opens the restore assistant and walks it to this step, the last one with two titles chosen. */
const restoring = (step) => async (p) => {
  await p.getByRole("button", { name: /^(Wiederherstellen|Restore)$/ }).click();
  for (let i = 1; i < step; i++) await p.getByRole("button", { name: /^(Weiter|Continue)$/ }).click();
  if (step === 3) for (const n of [0, 2]) await p.getByRole("dialog").getByRole("checkbox").nth(n).click();
};
/** Scrolls the first of these section headings that the page shows to just under the top of its scroller. */
const toFirstHeading = (titles) => async (p) => {
  await p.waitForTimeout(400);
  await p.evaluate((ts) => {
    const heading = [...document.querySelectorAll("h2")].find((h) => ts.includes(h.textContent?.trim() ?? ""));
    heading?.scrollIntoView({ block: "start" });
    let box = heading?.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && getComputedStyle(box).overflowY !== "visible")) box = box.parentElement;
    box?.scrollBy(0, -24);
  }, titles);
};
/** Centres a setting the way a deep link lands on it, for the screens that start from one. */
const landOn = (setting, card) => async (p) => {
  await p.waitForTimeout(400);
  const found = await p.evaluate((s) => {
    const el = document.querySelector(`[data-setting="${s}"]`);
    el?.scrollIntoView({ block: "center" });
    return el !== null;
  }, setting);
  if (!found && card) await toCard(card)(p);
};
/** Chooses one part of the detail page's switch and scrolls the switch to the top, where its rows can be judged. */
const openTab = (name) => async (p) => {
  const tab = p.getByRole("radio", { name }).first();
  await tab.click();
  await p.waitForTimeout(600);
  await tab.evaluate((el) => {
    const main = document.getElementById("main");
    main.scrollTo(0, main.scrollTop + el.getBoundingClientRect().top - 90);
  });
};
/** A search with eight filters on, and the two presses that show them all. */
const FILTERED = "/search?genre=Action&tag=Isekai&format=TV&format=MOVIE&service=1&service=2&score=80&rank=60&min=12&max=26&unlisted=1&sort=POPULARITY_DESC";
const openFilters = async (p) => {
  await p.getByRole("button", { name: /^(Filter|Filters)$/ }).first().click();
  await p.waitForTimeout(500);
};
const allFilters = async (p) => {
  await p.getByRole("button", { name: /^(Weitere Filter|More filters)/ }).click();
  await p.getByRole("button", { name: /^(Episoden|Episodes)/ }).click();
};
/** Opens the last own post's editor or its delete question, as a press on its pencil or bin does. */
const onOwn = (name) => async (p) => {
  const button = p.getByRole("button", { name, exact: true }).last();
  await button.scrollIntoViewIfNeeded();
  await button.click();
};
/** Brings an element near the top of the page's scroller, once the page around it has settled. */
const toTop = (find) => async (p) => {
  const target = find(p);
  await target.waitFor();
  await target.evaluate((el) => {
    const main = document.getElementById("main");
    main.scrollTo(0, main.scrollTop + el.getBoundingClientRect().top - 120);
  });
};
const toTabs = toTop((p) => p.getByRole("radiogroup", { name: /^(Mehr zu|More about)/ }));
const toHeading = (name) => toTop((p) => p.getByRole("heading", { name }));
const openCast = openTab(/^(Besetzung|Cast)$/);
const statusButton = (p) => p.locator('[title="Status ändern"], [title="Change status"], [title="Status wählen"], [title="Choose a status"]').first();
/** Writes a status update and sends it, which someone new meets the posting rules on. */
const firstPost = async (p) => {
  await p.locator("main textarea").first().fill("Frieren, Folge 28. Diese Musik!");
  await p.locator("main form button[type=submit]").first().click();
};
/** Selects the list's first three covers and lays them on one stack through the bulk bar, as a person would. */
async function stackFirstThree(p) {
  await p.getByRole("button", { name: "Auswählen" }).first().click();
  for (let i = 0; i < 3; i++) await p.locator("[data-media-id] [data-fills-frame]").nth(i).click();
  await p.getByRole("button", { name: "Stapeln" }).click();
  await p.waitForTimeout(400);
}

/** Opens the three dots of the first post by someone else, or takes one of its rows after that. */
const onDots = (row) => async (p) => {
  const dots = p.getByRole("button", { name: /^(Weitere Aktionen|More actions)$/ }).first();
  await dots.scrollIntoViewIfNeeded();
  await dots.click();
  if (!row) return;
  await p.getByRole("menuitem", { name: row }).or(p.getByRole("dialog").getByRole("button", { name: row })).first().click();
  await p.waitForTimeout(500);
};
const REPORT = /(melden$|^Report )/;
const BLOCK = /( blockieren$|^Block )/;

export const SCREENS = [
  { id: "d1-uebersicht", w: 1232, h: 800, route: "/" },
  { id: "d1-uebersicht-fenster", w: 1536, h: 960, route: "/" },
  { id: "d1-uebersicht-erkannt", w: 1536, h: 960, route: "/", playing: true },
  { id: "d1-uebersicht-scroll", w: 1536, h: 2300, route: "/" },
  { id: "p1-uebersicht-erkannt", w: 405, h: 860, phone: true, route: "/", playing: true },
  { id: "p1-uebersicht-lang", w: 405, h: 2600, phone: true, route: "/" },
  { id: "p1-seite-eins", w: 405, h: 860, phone: true, route: "/" },
  // The longest festive greeting on the phone, where the banner grows with its lines and the image's source stays clear.
  { id: "p158-uebersicht-geburtstag", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-06-15T18:30:00"), birthday: "6-15" },
  { id: "d200-einstellungen-geburtstag", w: 1232, h: 900, route: "/settings?pane=appearance", birthday: "6-15", act: toCard("Sprache & Bewegung") },
  // Festive days: the pieces over the whole Overview and the sign on the wordmark.
  { id: "d201-neujahr", w: 1232, h: 800, route: "/", at: new Date("2028-01-01T18:30:00"), festive: true },
  { id: "p159-neujahr", w: 405, h: 860, phone: true, route: "/", at: new Date("2028-01-01T18:30:00"), festive: true },
  { id: "d202-heiligabend", w: 1232, h: 800, route: "/", at: new Date("2027-12-24T18:30:00"), festive: true },
  { id: "p160-heiligabend", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-12-24T18:30:00"), festive: true },
  { id: "d203-halloween", w: 1232, h: 800, route: "/", at: new Date("2027-10-31T18:30:00"), festive: true },
  { id: "p161-halloween", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-10-31T18:30:00"), festive: true },
  { id: "d204-tanabata", w: 1232, h: 800, route: "/", at: new Date("2027-07-07T18:30:00"), festive: true },
  { id: "p162-tanabata", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-07-07T18:30:00"), festive: true },
  { id: "d205-diwali", w: 1232, h: 800, route: "/", at: new Date("2027-10-29T18:30:00"), festive: true },
  { id: "p163-diwali", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-10-29T18:30:00"), festive: true },
  { id: "d206-ostern", w: 1232, h: 800, route: "/", at: new Date("2027-03-28T18:30:00"), festive: true },
  { id: "p164-ostern", w: 405, h: 860, phone: true, route: "/", at: new Date("2027-03-28T18:30:00"), festive: true },
  { id: "p1-seite-zwei", w: 405, h: 860, phone: true, route: "/", act: (p) => p.evaluate(() => { const el = document.querySelector("[data-pager]"); el?.scrollTo({ left: el.scrollWidth }); }) },
  { id: "p1-seite-wischen", w: 405, h: 860, phone: true, route: "/", act: (p) => p.evaluate(() => { const el = document.querySelector("[data-pager]"); if (el) { el.style.scrollSnapType = "none"; el.scrollLeft = el.clientWidth * 0.45; } }) },
  { id: "d101-uebersicht-aufholen", w: 1536, h: 960, route: "/", act: toFirstHeading(["Aufholen", "Weiterschauen und -lesen"]) },
  { id: "p72-uebersicht-aufholen", w: 405, h: 860, phone: true, route: "/", act: toFirstHeading(["Aufholen", "Weiterschauen und -lesen"]) },
  { id: "d2-liste", w: 1232, h: 800, route: "/list", act: (p) => p.locator("[data-media-id]").nth(2).click({ button: "right" }) },
  { id: "d3-detail", w: 1232, h: 800, route: "/media/178789", act: (p) => statusButton(p).click() },
  { id: "d4-einstellungen", w: 1232, h: 800, route: "/settings?pane=appearance" },
  { id: "d-einstellungen-fenster", w: 1536, h: 960, route: "/settings?pane=detection" },
  { id: "d109-player", w: 1232, h: 800, route: "/settings?pane=detection", act: async (p) => {
    await toCard("Weitere Player")(p);
    await p.getByRole("button", { name: "Aus offenen Fenstern wählen …" }).click();
    await p.waitForTimeout(400);
  } },
  { id: "d56-hinzufuegen", w: 1232, h: 800, route: "/media/178789", mock: "off-list", act: (p) => statusButton(p).click() },
  { id: "p41-hinzufuegen", w: 405, h: 860, phone: true, route: "/media/178789", mock: "off-list", act: (p) => statusButton(p).click() },
  { id: "d57-statusfarbe", w: 1232, h: 900, route: "/settings?pane=appearance", mock: "status-low", act: async (p) => {
    await p.getByRole("button", { name: /^Pausiert/ }).first().click();
    await p.getByText("Farben der Listenstatus").evaluate((el) => el.scrollIntoView({ block: "start" }));
  } },
  { id: "d58-statusfarben", w: 1232, h: 800, route: "/settings?pane=appearance", act: (p) => p.getByText("Farben der Listenstatus").evaluate((el) => el.scrollIntoView({ block: "start" })) },
  { id: "p42-statusfarbe", w: 405, h: 1000, phone: true, route: "/settings?pane=appearance", mock: "status-low", act: async (p) => {
    await p.getByRole("button", { name: /^Pausiert/ }).first().click();
    await p.getByText("Farben der Listenstatus").evaluate((el) => el.scrollIntoView({ block: "start" }));
  } },
  {
    id: "d5-palette",
    w: 1232,
    h: 800,
    route: "/list",
    act: async (p) => {
      const text = "Frieren: Beyond Journey's End auf 8 gesetzt";
      await p.evaluate((t) => window.__toast.getState().show({ kind: "success", text: t, action: { label: "Rückgängig", run: () => {} } }), text);
      await p.keyboard.press("Control+k");
      await p.keyboard.type("stat");
    },
  },
  { id: "p1-liste", w: 405, h: 860, phone: true, route: "/list" },
  { id: "p85-liste-tags", w: 405, h: 860, phone: true, route: "/list", mock: "tag-colours" },
  { id: "d130-liste-tags", w: 1232, h: 800, route: "/list", mock: "tag-colours" },
  { id: "p2-detail", w: 405, h: 860, phone: true, route: "/media/178789" },
  { id: "p43-detail-ohne-banner", w: 405, h: 1600, phone: true, route: "/media/178789", mock: "no-banner" },
  { id: "p44-detail-schmal", w: 360, h: 1600, phone: true, route: "/media/178789" },
  { id: "p45-uebersicht-ohne-banner", w: 405, h: 860, phone: true, route: "/", mock: "no-banner" },
  { id: "p46-besetzung", w: 405, h: 1800, phone: true, route: "/media/178789", act: openCast },
  { id: "p47-besetzung-schmal", w: 320, h: 1800, phone: true, route: "/media/178789", act: openCast },
  { id: "p48-detail-reihe", w: 405, h: 860, phone: true, route: "/media/195516" },
  { id: "p50-detail-laedt", w: 405, h: 860, phone: true, route: "/media/178789", mock: "detail-pending" },
  { id: "p51-titelsprache", w: 405, h: 860, phone: true, route: "/settings?pane=appearance&setting=titleLanguage", act: landOn("titleLanguage", "Sprache & Bewegung") },
  { id: "p52-liste-original", w: 405, h: 860, phone: true, route: "/list", mock: "titles-native" },
  { id: "p53-hintergrund", w: 405, h: 860, phone: true, route: "/settings?pane=account", act: toCard("Benachrichtigungen im Hintergrund") },
  { id: "d59-detail-reihe", w: 1232, h: 800, route: "/media/195516" },
  { id: "d60-detail-ohne-banner", w: 1232, h: 800, route: "/media/178789", mock: "no-banner" },
  { id: "d61-uebersicht-ohne-banner", w: 1232, h: 800, route: "/", mock: "no-banner" },
  { id: "d63b-franchise-laedt", w: 1232, h: 800, route: "/franchise/178789", mock: "franchise-pending" },
  { id: "d63-detail-laedt", w: 1232, h: 800, route: "/media/178789", mock: "detail-pending" },
  { id: "d64-detail-schmal", w: 768, h: 700, route: "/media/178789", act: toCard("So bewertet die Community") },
  { id: "d65-detail-mittel", w: 1000, h: 700, route: "/media/178789", act: toCard("So bewertet die Community") },
  { id: "d66-detail-breit", w: 1232, h: 700, route: "/media/178789", act: toCard("So bewertet die Community") },
  { id: "d114-detail-infos", w: 1920, h: 1000, route: "/media/178789", act: toCard("Informationen") },
  { id: "d186-sprachpakete", w: 1232, h: 800, route: "/settings?pane=appearance", mock: "packs", act: toCard("Sprache & Bewegung") },
  { id: "p143-sprachpakete", w: 405, h: 860, phone: true, route: "/settings?pane=appearance", mock: "packs", act: toCard("Sprache & Bewegung") },
  { id: "d67-titelsprache", w: 1232, h: 800, route: "/settings?pane=appearance&setting=titleLanguage", act: landOn("titleLanguage", "Sprache & Bewegung") },
  { id: "d68-liste-romaji", w: 1232, h: 800, route: "/list", mock: "titles-romaji" },
  { id: "d69-detail-original", w: 1232, h: 800, route: "/media/178789", mock: "titles-native" },
  { id: "d70-erkennung-original", w: 1232, h: 800, route: "/list", mock: "titles-native", playing: true },
  { id: "d71-glocke-original", w: 1232, h: 800, route: "/list", mock: "titles-native", act: (p) => p.getByRole("button", { name: "Benachrichtigungen" }).first().click() },
  { id: "d72-benachrichtigungen-filter", w: 1232, h: 1500, route: "/notifications", mock: "filter-moderate" },
  { id: "d73-benachrichtigungen-aufgeklappt", w: 1232, h: 800, route: "/notifications", act: (p) => p.getByRole("button", { name: /gefällt 2 deiner Aktivitäten/ }).first().click() },
  { id: "d74-benachrichtigungen-verschleiert", w: 1232, h: 1500, route: "/notifications", mock: "blur-adult" },
  { id: "p54-benachrichtigungen-aufgeklappt", w: 405, h: 860, phone: true, route: "/notifications", act: (p) => p.getByRole("button", { name: /gefällt 2 deiner Aktivitäten/ }).first().click() },
  { id: "d75-stumm", w: 1232, h: 1300, route: "/settings?pane=detection&setting=airingNotify", act: landOn("airingNotify") },
  { id: "p55-stumm", w: 405, h: 1400, phone: true, route: "/settings?pane=detection&setting=airingNotify", act: landOn("airingNotify") },
  { id: "d76-profil-vergleich", w: 1232, h: 1500, route: "/user/Mikan?tab=compare" },
  { id: "d77-profil-listen", w: 1232, h: 1500, route: "/user/Mikan?tab=lists" },
  { id: "d78-profil-uebersicht", w: 1232, h: 1500, route: "/user/Mikan" },
  { id: "p56-profil-vergleich", w: 405, h: 2200, phone: true, route: "/user/Mikan?tab=compare" },
  { id: "p57-profil-listen", w: 405, h: 2200, phone: true, route: "/user/Mikan?tab=lists" },
  { id: "p58-profil-uebersicht", w: 405, h: 2200, phone: true, route: "/user/Mikan" },
  { id: "d79-tastenkuerzel", w: 1232, h: 1000, route: "/settings?pane=desktop", mock: "hotkey-portal", act: toCard("System") },
  { id: "d80-tastenkuerzel-x11", w: 1232, h: 1000, route: "/settings?pane=desktop", act: toCard("System") },
  { id: "d81-eigene-listen", w: 1232, h: 1000, route: "/settings?pane=account", act: landOn("customLists") },
  { id: "d82-eigene-listen-loeschen", w: 1232, h: 1000, route: "/settings?pane=account", act: async (p) => {
    await landOn("customLists")(p);
    await p.getByRole("button", { name: "Löschen: Ghibli" }).click();
    await p.waitForTimeout(400);
  } },
  { id: "p59-eigene-listen", w: 405, h: 1300, phone: true, route: "/settings?pane=account", act: landOn("customLists") },
  { id: "p3-editor", w: 405, h: 860, phone: true, route: "/media/178789", act: (p) => statusButton(p).click() },
  { id: "p4-mehr", w: 405, h: 860, phone: true, route: "/", act: (p) => p.getByText("Mehr", { exact: true }).last().click() },
  { id: "p5-einstellungen", w: 405, h: 860, phone: true, route: "/settings" },
  { id: "p19-darstellung", w: 405, h: 2000, phone: true, route: "/settings?pane=appearance" },
  { id: "d32-darstellung-lang", w: 1232, h: 2000, route: "/settings?pane=appearance" },
  { id: "d83-fehler", w: 1232, h: 800, route: "/media/178789", mock: "throttled" },
  { id: "d85-glocke-fehler", w: 1232, h: 800, route: "/list", mock: "throttled", act: (p) => p.getByRole("button", { name: "Benachrichtigungen" }).first().click() },
  { id: "d86-offline", w: 1232, h: 800, route: "/media/178789", mock: "offline" },
  { id: "p60-fehler", w: 405, h: 860, phone: true, route: "/seasonal", mock: "throttled" },
  { id: "d84-inhaltsfilter", w: 1232, h: 800, route: "/settings?pane=appearance", act: (p) => p.locator('[data-setting="contentFilter"]').scrollIntoViewIfNeeded() },
  { id: "p61-inhaltsfilter", w: 405, h: 860, phone: true, route: "/settings?pane=appearance", act: (p) => p.locator('[data-setting="contentFilter"]').scrollIntoViewIfNeeded() },
  { id: "d33-konto-lang", w: 1232, h: 2400, route: "/settings?pane=account" },
  { id: "p20-konto-lang", w: 405, h: 3600, phone: true, route: "/settings?pane=account" },
  { id: "d34-erkennung-lang", w: 1232, h: 2400, route: "/settings?pane=detection" },
  { id: "d35-bibliothek-lang", w: 1232, h: 2000, route: "/settings?pane=library" },
  { id: "d36-desktop-lang", w: 1232, h: 2400, route: "/settings?pane=desktop" },
  { id: "d37-daten-lang", w: 1232, h: 2400, route: "/settings?pane=data" },
  { id: "d38-erweitert-lang", w: 1232, h: 2000, route: "/settings?pane=advanced" },
  { id: "p21-erkennung-lang", w: 405, h: 3600, phone: true, route: "/settings?pane=detection" },
  { id: "p22-daten-lang", w: 405, h: 3000, phone: true, route: "/settings?pane=data" },
  { id: "p23-erweitert-lang", w: 405, h: 2400, phone: true, route: "/settings?pane=advanced" },
  { id: "p24-konto-anilist", w: 405, h: 1300, phone: true, route: "/settings?pane=account", act: toCard("Kontoeinstellungen") },
  { id: "p25-jellyfin", w: 405, h: 1800, phone: true, route: "/settings?pane=detection", act: toCard("Jellyfin-Server") },
  { id: "p26-jellyfin-aus", w: 405, h: 1500, phone: true, route: "/settings?pane=detection", mock: "jellyfin-out", act: toCard("Jellyfin-Server") },
  { id: "p27-backups", w: 405, h: 800, phone: true, route: "/settings?pane=data", act: toCard("Backups") },
  { id: "p28-erkennung-schmal", w: 320, h: 900, phone: true, route: "/settings?pane=detection", act: toCard("Mediensitzungen") },
  { id: "d41-social", w: 1232, h: 800, route: "/social" },
  { id: "d158-social-likes", w: 1232, h: 800, route: "/social", act: (p) => p.getByRole("button", { name: /Likes?, Namen zeigen/ }).first().click() },
  { id: "p122-social-likes", w: 405, h: 860, phone: true, route: "/social", act: (p) => p.getByRole("button", { name: /Likes?, Namen zeigen/ }).first().click() },
  { id: "d93-social-fokus", w: 1232, h: 800, route: "/social", act: (p) => p.locator("textarea").first().click() },
  { id: "d199-content-filter-on", w: 1232, h: 800, route: "/settings?pane=appearance", mock: "filter-moderate", act: (p) => p.locator('[data-setting="contentFilter"]').scrollIntoViewIfNeeded() },
  { id: "p157-content-filter-on", w: 405, h: 860, phone: true, route: "/settings?pane=appearance", mock: "filter-moderate", act: (p) => p.locator('[data-setting="contentFilter"]').scrollIntoViewIfNeeded() },
  { id: "d196-post-pictures", w: 1232, h: 1000, route: "/social", mock: "post-pictures" },
  { id: "d197-post-pictures-replies", w: 1232, h: 1000, route: "/activity/5002", mock: "post-pictures" },
  { id: "d198-bio-pictures", w: 1232, h: 1000, route: "/user/Mikan", mock: "post-pictures" },
  { id: "p154-post-pictures", w: 405, h: 860, phone: true, route: "/social", mock: "post-pictures" },
  { id: "p155-bio-pictures", w: 405, h: 1100, phone: true, route: "/user/Mikan", mock: "post-pictures" },
  { id: "p156-post-pictures-replies", w: 405, h: 1000, phone: true, route: "/activity/5002", mock: "post-pictures" },
  { id: "d42-profil", w: 1232, h: 800, route: "/user/Kyusetzu" },
  { id: "d43-forum", w: 1232, h: 800, route: "/forum" },
  { id: "d44-thread", w: 1232, h: 1100, route: "/thread/44" },
  { id: "d161-eigener-kommentar", w: 1232, h: 800, route: "/thread/44", act: onOwn(/^(Bearbeiten|Edit)$/) },
  { id: "d162-eigener-thread", w: 1232, h: 800, route: "/thread/44", act: (p) => p.getByRole("button", { name: /^(Bearbeiten|Edit)$/ }).first().click() },
  { id: "d163-loeschen", w: 1232, h: 800, route: "/thread/44", act: onOwn(/^(Löschen|Delete)$/) },
  { id: "d164-eigener-beitrag", w: 1232, h: 800, route: "/activity/5006", act: onOwn(/^(Bearbeiten|Edit)$/) },
  { id: "p127-eigener-kommentar", w: 360, h: 860, phone: true, route: "/thread/44", act: onOwn(/^(Bearbeiten|Edit)$/) },
  { id: "p128-eigener-beitrag", w: 405, h: 860, phone: true, route: "/activity/5006" },
  { id: "d45-aktivitaet", w: 1232, h: 800, route: "/activity/5002" },
  { id: "p29-social", w: 405, h: 860, phone: true, route: "/social" },
  { id: "d187-social-mehr", w: 1232, h: 800, route: "/social", act: onDots() },
  { id: "d188-melden", w: 1232, h: 800, route: "/social", act: onDots(REPORT) },
  { id: "d189-blockieren", w: 1232, h: 800, route: "/thread/44", act: onDots(BLOCK) },
  { id: "d190-profil-mehr", w: 1232, h: 800, route: "/user/TsubameNoYume", act: onDots() },
  { id: "d191-thread-blockiert", w: 1232, h: 1100, route: "/thread/44", mock: "blocked" },
  { id: "d192-blockierte-liste", w: 1232, h: 800, route: "/settings?pane=appearance", mock: "blocked", act: toCard("Blockierte Personen") },
  { id: "p144-social-mehr", w: 405, h: 860, phone: true, route: "/social", act: onDots() },
  { id: "p145-melden", w: 405, h: 860, phone: true, route: "/social", act: onDots(REPORT) },
  { id: "p146-blockieren", w: 320, h: 720, phone: true, route: "/thread/44", act: onDots(BLOCK) },
  { id: "p147-profil", w: 405, h: 860, phone: true, route: "/user/TsubameNoYume" },
  { id: "p148-profil-blockiert", w: 405, h: 860, phone: true, route: "/user/TsubameNoYume", mock: "blocked" },
  { id: "p149-blockierte-liste", w: 320, h: 720, phone: true, route: "/settings?pane=appearance", mock: "blocked", act: toCard("Blockierte Personen") },
  { id: "p150-thread-blockiert", w: 320, h: 720, phone: true, route: "/thread/44", mock: "blocked", act: toTop((p) => p.getByText(/^(Kommentar einer blockierten Person|Comment by someone you blocked)$/).first()) },
  { id: "p30-profil", w: 405, h: 860, phone: true, route: "/user/Mikan" },
  { id: "p31-forum", w: 405, h: 860, phone: true, route: "/forum" },
  { id: "p32-thread", w: 405, h: 1400, phone: true, route: "/thread/44" },
  { id: "p35-editor-mehr", w: 405, h: 860, phone: true, route: "/social", act: (p) => p.getByRole("button", { name: "Weitere Formatierungen" }).click() },
  { id: "p33-profil-selbst", w: 405, h: 860, phone: true, route: "/user/Kyusetzu" },
  { id: "p34-profil-lang", w: 405, h: 860, phone: true, route: "/user/TsubameNoYume" },
  { id: "d46-statistik", w: 1232, h: 1600, route: "/stats" },
  { id: "p40-statistik-schmal", w: 320, h: 2000, phone: true, route: "/stats" },
  { id: "d48-stat-bewertungen", w: 1232, h: 1400, route: "/stats", act: (p) => p.getByRole("tab", { name: "Bewertungen" }).click() },
  { id: "d49-stat-jahre", w: 1232, h: 1400, route: "/stats", act: (p) => p.getByRole("tab", { name: "Jahre" }).click() },
  { id: "d50-stat-genres", w: 1232, h: 1800, route: "/stats", act: (p) => p.getByRole("tab", { name: "Genres & Tags" }).click() },
  { id: "d51-stat-mitwirkende", w: 1232, h: 1600, route: "/stats", act: (p) => p.getByRole("tab", { name: "Mitwirkende & Studios" }).click() },
  { id: "d52-bibliothek", w: 1232, h: 1000, route: "/library" },
  { id: "d53-figur", w: 1232, h: 1000, route: "/character/41" },
  { id: "d54-staff", w: 1232, h: 1000, route: "/staff/500" },
  { id: "d156-staff-originalnamen", w: 1232, h: 1000, route: "/staff/500", mock: "native-names" },
  { id: "d172-forum-part", w: 1232, h: 1000, route: "/media/178789?tab=forum", act: toTabs },
  { id: "p133-forum-part", w: 405, h: 1000, phone: true, route: "/media/178789?tab=forum", act: toTabs },
  { id: "p134-forum-part-open", w: 360, h: 1000, phone: true, route: "/media/178789?tab=forum", act: async (p) => { await toTabs(p); await p.locator("main [aria-controls][aria-expanded=false]").filter({ hasText: /13/ }).click(); } },
  { id: "d173-empfohlen", w: 1232, h: 800, route: "/media/178789", act: toHeading(/^(Empfohlen|Recommended)$/) },
  { id: "p135-empfohlen", w: 405, h: 860, phone: true, route: "/media/178789", act: toHeading(/^(Empfohlen|Recommended)$/) },
  { id: "d174-thread-about", w: 1232, h: 900, route: "/media/178789?tab=forum", act: async (p) => { await toTabs(p); await p.getByRole("button", { name: /^(Neuer Thread|New thread)$/ }).click(); } },
  { id: "d157-besetzung-originalnamen", w: 1232, h: 1700, route: "/media/178789?tab=cast", mock: "native-names" },
  { id: "p121-besetzung-originalnamen", w: 405, h: 2600, phone: true, route: "/media/178789?tab=cast", mock: "native-names" },
  { id: "d175-staff-mine", w: 1232, h: 1400, route: "/staff/500?mine=1", act: toFirstHeading(["Rollen"]) },
  { id: "p136-staff-mine", w: 405, h: 1400, phone: true, route: "/staff/500?mine=1", act: toFirstHeading(["Rollen"]) },
  { id: "d176-stat-titles", w: 1232, h: 1000, route: "/stats?tab=genresTags&titles=genre:Fantasy", mock: "stats-rich" },
  { id: "p137-stat-titles", w: 405, h: 1400, phone: true, route: "/stats?tab=genresTags&titles=genre:Fantasy", mock: "stats-rich" },
  { id: "d177-stat-titles-tag", w: 1232, h: 1000, route: "/stats?tab=genresTags&titles=tag:Magic", mock: "stats-rich" },
  { id: "p138-sort-menu", w: 405, h: 860, phone: true, route: "/list", act: (p) => p.locator('[aria-label^="Sortierung"], [aria-label^="Sort:"]').first().click() },
  { id: "d102-staff-rollen", w: 1232, h: 1400, route: "/staff/500", act: toFirstHeading(["Rollen"]) },
  { id: "p73-staff-rollen", w: 405, h: 1600, phone: true, route: "/staff/500", act: toFirstHeading(["Rollen"]) },
  { id: "d104-studio", w: 1232, h: 1400, route: "/studio/31" },
  { id: "p75-studio", w: 405, h: 1600, phone: true, route: "/studio/31" },
  { id: "d55-ueber", w: 1232, h: 1000, route: "/about" },
  { id: "d55-ueber-lang", w: 1232, h: 2000, route: "/about" },
  { id: "d94-neu-stable", w: 1232, h: 800, route: "/", mock: "neu-stable", act: (p) => p.getByRole("dialog").waitFor() },
  { id: "d95-neu-nightly", w: 1232, h: 800, route: "/", mock: "neu-nightly", act: (p) => p.getByRole("dialog").waitFor() },
  { id: "d96-aenderungen", w: 1232, h: 800, route: "/about", act: (p) => p.getByRole("button", { name: "Changelog", exact: true }).click() },
  { id: "p38-figur", w: 405, h: 1400, phone: true, route: "/character/41" },
  { id: "p39-ueber", w: 405, h: 1400, phone: true, route: "/about" },
  { id: "p65-neu-stable", w: 405, h: 860, phone: true, route: "/", mock: "neu-stable", act: (p) => p.getByRole("dialog").waitFor() },
  { id: "p66-neu-nightly", w: 405, h: 860, phone: true, route: "/", mock: "neu-nightly", act: (p) => p.getByRole("dialog").waitFor() },
  { id: "p67-aenderungen", w: 405, h: 860, phone: true, route: "/about", act: (p) => p.getByRole("button", { name: "Changelog", exact: true }).click() },
  { id: "d47-wrapped", w: 1232, h: 1600, route: "/wrapped" },
  { id: "d105-stat-uebersicht-reich", w: 1232, h: 1500, route: "/stats", mock: "stats-rich" },
  { id: "d106-stat-bewertungen-reich", w: 1232, h: 1500, route: "/stats?tab=ratings", mock: "stats-rich" },
  { id: "d107-stat-jahre-reich", w: 1232, h: 1900, route: "/stats?tab=years", mock: "stats-rich" },
  { id: "d108-stat-genres-reich", w: 1232, h: 2000, route: "/stats?tab=genresTags", mock: "stats-rich" },
  { id: "p76-stat-uebersicht-reich", w: 405, h: 2000, phone: true, route: "/stats", mock: "stats-rich" },
  { id: "p77-stat-bewertungen-reich", w: 405, h: 2200, phone: true, route: "/stats?tab=ratings", mock: "stats-rich" },
  { id: "p78-stat-jahre-reich", w: 405, h: 2600, phone: true, route: "/stats?tab=years", mock: "stats-rich" },
  { id: "p79-stat-genres-reich", w: 405, h: 2400, phone: true, route: "/stats?tab=genresTags", mock: "stats-rich" },
  { id: "d109-adult-optionen", w: 1232, h: 1100, route: "/settings?pane=account", act: toCard("Kontoeinstellungen") },
  { id: "p80-adult-optionen", w: 405, h: 1400, phone: true, route: "/settings?pane=account", act: toCard("Kontoeinstellungen") },
  { id: "d110-follower-selbst", w: 1232, h: 900, route: "/user/Kyusetzu?tab=followers" },
  { id: "d111-gegenseitig", w: 1232, h: 900, route: "/user/Mikan?tab=mutual" },
  { id: "d112-follower-entfernen", w: 1232, h: 900, route: "/user/Kyusetzu?tab=followers", act: async (p) => {
    await p.locator('[aria-label$="aus deinen Followern entfernen"]').first().click();
    await p.waitForTimeout(400);
  } },
  { id: "p81-follower-selbst", w: 405, h: 1100, phone: true, route: "/user/Kyusetzu?tab=followers" },
  { id: "p82-gegenseitig", w: 405, h: 1100, phone: true, route: "/user/Mikan?tab=mutual" },
  { id: "d113-konto-titelleiste", w: 1232, h: 800, route: "/" },
  { id: "p36-statistik", w: 405, h: 2400, phone: true, route: "/stats" },
  { id: "p37-wrapped", w: 405, h: 2400, phone: true, route: "/wrapped" },
  { id: "d39-jellyfin", w: 1232, h: 1100, route: "/settings?pane=detection", act: toCard("Jellyfin-Server") },
  { id: "d40-jellyfin-aus", w: 1232, h: 1000, route: "/settings?pane=detection", mock: "jellyfin-out", act: toCard("Jellyfin-Server") },
  { id: "d6-sortierung", w: 1232, h: 800, route: "/list", act: (p) => p.locator('[aria-label^="Sortierung"], [aria-label^="Sort:"]').first().click() },
  { id: "p6-aktionen", w: 405, h: 860, phone: true, route: "/list", act: (p) => longPress(p, p.locator("[data-media-id]").nth(1)) },
  { id: "d89-editor-liste", w: 1232, h: 800, route: "/list", act: async (p) => {
    await p.getByRole("radio", { name: "Liste" }).first().click();
    await p.waitForTimeout(400);
    await p.getByRole("button", { name: "Bearbeiten" }).nth(1).click();
  } },
  { id: "p62-editor-liste", w: 405, h: 860, phone: true, route: "/list", act: async (p) => {
    await p.locator("main [data-media-id]").first().dispatchEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    await p.getByRole("menuitem", { name: "Bearbeiten", exact: true }).click({ timeout: 5000 });
  } },
  { id: "d92-erkennung-listenende", w: 1232, h: 800, route: "/list", playing: true, act: (p) => p.evaluate(() => document.querySelectorAll(".overflow-y-auto").forEach((el) => (el.scrollTop = el.scrollHeight))) },
  { id: "p63-erkennung-listenende", w: 405, h: 860, phone: true, route: "/list", playing: true, act: (p) => p.evaluate(() => document.querySelectorAll(".overflow-y-auto").forEach((el) => (el.scrollTop = el.scrollHeight))) },
  { id: "d7-bearbeiten", w: 1232, h: 800, route: "/list", act: (p) => fromMenu(p, "Bearbeiten") },
  { id: "d186-editor-daten", w: 1232, h: 800, route: "/list", act: editDates },
  { id: "p143-editor-daten", w: 405, h: 860, phone: true, route: "/list", act: editDates },
  { id: "d8-bestaetigen", w: 1232, h: 800, route: "/list", act: (p) => fromMenu(p, "Von der Liste entfernen") },
  { id: "d9-cover", w: 1232, h: 800, route: "/media/178789", act: (p) => p.getByRole("button", { name: "Cover im Vollbild ansehen" }).first().click() },
  { id: "d10-suchseite", w: 1232, h: 800, route: "/search", act: (p) => p.keyboard.type("Frieren") },
  { id: "d90-suche-trend", w: 1232, h: 800, route: "/search", act: (p) => p.getByRole("link", { name: /Gerade im Trend/ }).first().click() },
  { id: "d91-suche-filter-auf", w: 1232, h: 800, route: "/search", act: async (p) => {
    await p.getByRole("link", { name: /Gerade im Trend/ }).first().click();
    await p.waitForTimeout(500);
    await p.getByRole("button", { name: /^Genre/ }).first().click();
  } },
  { id: "d165-suche-filter", w: 1232, h: 800, route: FILTERED },
  { id: "d166-suche-filter-ganz", w: 1232, h: 1180, route: FILTERED, act: allFilters },
  { id: "d167-suche-dienste", w: 1232, h: 800, route: FILTERED, act: (p) => p.getByRole("button", { name: /^(Dienst|Service)$/ }).click() },
  { id: "p129-suche-filter", w: 405, h: 860, phone: true, route: FILTERED, act: openFilters },
  { id: "p130-suche-filter-ganz", w: 320, h: 860, phone: true, route: FILTERED, act: async (p) => { await openFilters(p); await allFilters(p); } },
  { id: "d168-aufraeumen", w: 1232, h: 1180, route: "/list?care=1", mock: "care" },
  { id: "p131-aufraeumen", w: 405, h: 1400, phone: true, route: "/list?care=1", mock: "care" },
  { id: "d169-wiederherstellen-was", w: 1232, h: 800, route: "/settings?pane=data", act: restoring(1) },
  { id: "d170-wiederherstellen-woher", w: 1232, h: 800, route: "/settings?pane=data", act: restoring(2) },
  { id: "d171-wiederherstellen-liste", w: 1232, h: 800, route: "/settings?pane=data", act: restoring(3) },
  { id: "p132-wiederherstellen-liste", w: 405, h: 860, phone: true, route: "/settings?pane=data", act: restoring(3) },
  { id: "d178-search-friends", w: 1232, h: 800, route: "/search" },
  { id: "p139-search-friends", w: 405, h: 1100, phone: true, route: "/search" },
  { id: "d179-friends-list", w: 1232, h: 800, route: "/search?browse=friends" },
  { id: "p140-friends-list", w: 405, h: 860, phone: true, route: "/search?browse=friends" },
  { id: "d180-reviews", w: 1232, h: 800, route: "/search?scope=REVIEWS" },
  { id: "d181-review-open", w: 1232, h: 800, route: "/search?scope=REVIEWS", act: (p) => p.locator("button[aria-controls][aria-expanded=false]", { hasText: "Rätsel" }).click() },
  { id: "p141-reviews", w: 405, h: 860, phone: true, route: "/search?scope=REVIEWS" },
  { id: "d182-profile-reviews", w: 1232, h: 1000, route: "/user/Mikan?tab=reviews" },
  { id: "d183-cast-narrow", w: 1000, h: 900, route: "/media/178789?tab=cast", act: openCast },
  { id: "d184-detail-one-column", w: 834, h: 1000, route: "/media/178789" },
  { id: "d185-settings-narrow", w: 768, h: 1000, route: "/settings?pane=account" },
  { id: "p142-profile-reviews", w: 405, h: 1100, phone: true, route: "/user/Mikan?tab=reviews" },
  // The posting rules: asked before the first post, and to read again in About.
  { id: "d193-post-rules", w: 1232, h: 800, route: "/social", mock: "rules-new", act: firstPost },
  { id: "p151-post-rules", w: 405, h: 860, phone: true, route: "/social", mock: "rules-new", act: firstPost },
  { id: "p152-post-rules-narrow", w: 320, h: 640, phone: true, route: "/social", mock: "rules-new", act: firstPost },
  { id: "d194-about-rules", w: 1232, h: 1000, route: "/about", act: toCard("Regeln für Beiträge") },
  { id: "d195-about-rules-open", w: 1232, h: 800, route: "/about", act: (p) => p.getByRole("button", { name: "Regeln ansehen" }).click() },
  { id: "p153-about-rules", w: 405, h: 860, phone: true, route: "/about", act: toCard("Regeln für Beiträge") },
  { id: "d31-suchseite-start", w: 1232, h: 800, route: "/search" },
  { id: "p18-suchseite", w: 405, h: 860, phone: true, route: "/search" },
  // The browse sections whole: every anime section down to the top list, manga's, and the people's portrait cards.
  { id: "d97-suche-anime-ganz", w: 1232, h: 2100, route: "/search" },
  { id: "d98-suche-manga", w: 1232, h: 1900, route: "/search?scope=MANGA" },
  { id: "d99-suche-charaktere", w: 1232, h: 800, route: "/search?scope=CHARACTERS" },
  { id: "d100-suche-geburtstage", w: 1232, h: 800, route: "/search?scope=STAFF&browse=birthdays" },
  { id: "p68-suche-anime-ganz", w: 405, h: 2300, phone: true, route: "/search" },
  { id: "p69-suche-charaktere", w: 405, h: 1100, phone: true, route: "/search?scope=CHARACTERS" },
  // The narrowest phone, where a long people heading must keep its link in the row.
  { id: "p70-suche-mitwirkende-schmal", w: 320, h: 860, phone: true, route: "/search?scope=STAFF" },
  { id: "p71-suche-beliebteste-schmal", w: 320, h: 860, phone: true, route: "/search?scope=CHARACTERS&browse=favourites" },
  {
    id: "d11-leiste-zu",
    w: 1232,
    h: 800,
    route: "/list",
    act: async (p) => {
      await p.getByRole("button", { name: "Leiste einklappen" }).click();
      await p.waitForTimeout(400);
      await p.locator('nav a[href="#/calendar"]').first().hover();
    },
  },
  { id: "d13-palette-leer", w: 1232, h: 800, route: "/list", act: (p) => p.keyboard.press("Control+k") },
  {
    id: "d14-palette-zuletzt",
    w: 1232,
    h: 800,
    route: "/list",
    act: async (p) => {
      await p.evaluate(() => localStorage.setItem("karasu-palette-recent", JSON.stringify(["/calendar", "command:sync", "/stats"])));
      await p.keyboard.press("Control+k");
    },
  },
  { id: "d12-glocke", w: 1232, h: 800, route: "/list", act: (p) => p.getByRole("button", { name: "Benachrichtigungen" }).first().click() },
  { id: "d15-benachrichtigungen", w: 1232, h: 800, route: "/notifications" },
  { id: "d21-detail", w: 1232, h: 800, route: "/media/178789" },
  { id: "d8-detail-fenster", w: 1536, h: 960, route: "/media/178789" },
  { id: "d8-detail-ganz", w: 1536, h: 2600, route: "/media/178789" },
  { id: "p8-detail-ganz", w: 405, h: 3400, phone: true, route: "/media/178789" },
  { id: "d25-raster-hover", w: 1232, h: 800, route: "/list", act: (p) => p.locator("[data-media-id]").nth(1).hover() },
  { id: "d115-liste-gruppiert", w: 1232, h: 800, route: "/list?group=tag" },
  { id: "p83-liste-gruppiert", w: 405, h: 860, phone: true, route: "/list?group=tag" },
  { id: "d119-stapel-umbenannt", w: 1232, h: 800, route: "/list", act: async (p) => { await stackFirstThree(p); await p.locator("[data-media-id]").first().click({ button: "right" }); await p.getByRole("menuitem", { name: "Stapel umbenennen" }).click(); await p.keyboard.type("Mushoku-Reihe"); await p.keyboard.press("Enter"); await p.waitForTimeout(300); } },
  { id: "d120-liste-kontext-gruppieren", w: 1232, h: 800, route: "/list", act: async (p) => { await p.getByRole("heading", { name: "Anime" }).first().click({ button: "right" }); await p.getByRole("menuitem", { name: "Gruppieren nach" }).hover(); await p.waitForTimeout(300); } },
  { id: "d121-stapel-ziehen", w: 1232, h: 800, route: "/list", act: async (p) => { await stackFirstThree(p); await p.locator("[data-media-id] button", { hasText: "3 Einträge" }).click(); const h = p.getByRole("button", { name: /zum Ordnen ziehen/ }).first(); const b = await h.boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.mouse.move(b.x + b.width / 2, b.y + 60, { steps: 6 }); await p.mouse.move(b.x + b.width / 2, b.y + 110, { steps: 6 }); } },
  { id: "d117-liste-stapel", w: 1232, h: 800, route: "/list", act: stackFirstThree },
  { id: "d118-liste-stapel-blatt", w: 1232, h: 800, route: "/list", act: async (p) => { await stackFirstThree(p); await p.locator("[data-media-id] button", { hasText: "3 Einträge" }).click(); } },
  { id: "p84-liste-stapel-blatt", w: 405, h: 860, phone: true, route: "/list", act: async (p) => { await stackFirstThree(p); await p.locator("[data-media-id] button", { hasText: "3 Einträge" }).click(); } },
  { id: "d116-liste-gruppiert-zu", w: 1232, h: 800, route: "/list?group=tag", act: async (p) => { await p.locator("nav[aria-label=Abschnitte] button").last().click(); await p.locator("nav[aria-label=Abschnitte] button", { hasText: "Rewatch" }).click(); } },
  { id: "d26-uebersicht-lang", w: 1232, h: 2600, route: "/" },
  { id: "p14-uebersicht-lang", w: 405, h: 4200, phone: true, route: "/" },
  { id: "d27-kalender", w: 1232, h: 800, route: "/calendar" },
  { id: "p15-kalender", w: 405, h: 860, phone: true, route: "/calendar" },
  { id: "d29-kalender-woche", w: 1440, h: 900, route: "/calendar" },
  { id: "d30-kalender-kacheln", w: 1232, h: 800, route: "/calendar", act: (p) => p.getByRole("button", { name: "Kacheln", exact: true }).click() },
  { id: "p17-kalender-kacheln", w: 405, h: 860, phone: true, route: "/calendar", act: (p) => p.getByRole("radio", { name: "Kacheln" }).click() },
  { id: "d28-saison", w: 1232, h: 800, route: "/seasonal" },
  { id: "p16-saison", w: 405, h: 860, phone: true, route: "/seasonal" },
  { id: "d152-detail-episoden", w: 1232, h: 800, route: "/media/178789", act: openTab(/^(Episoden|Episodes)$/) },
  { id: "p114-detail-episoden-neu", w: 405, h: 860, phone: true, route: "/media/195516", act: openTab(/^(Episoden|Episodes)$/) },
  { id: "d153-detail-reviews", w: 1232, h: 800, route: "/media/178789", act: openTab(/^Reviews$/) },
  { id: "d154-detail-besetzung", w: 1232, h: 800, route: "/media/178789", act: openCast },
  { id: "d155-detail-interesse", w: 1232, h: 800, route: "/media/178789", act: openTab(/^(Verlauf|Trends)$/) },
  { id: "p113-detail-episoden", w: 405, h: 860, phone: true, route: "/media/178789", act: openTab(/^(Episoden|Episodes)$/) },
  { id: "d159-detail-freunde", w: 1232, h: 800, route: "/media/178789", act: openTab(/^(Freunde|Friends)$/) },
  { id: "d160-detail-links", w: 1232, h: 800, route: "/media/178789", act: toCard("Links") },
  { id: "p123-detail-freunde", w: 405, h: 860, phone: true, route: "/media/178789", act: openTab(/^(Freunde|Friends)$/) },
  { id: "p124-detail-besetzung", w: 360, h: 860, phone: true, route: "/media/178789", act: openCast },
  { id: "p125-detail-verlauf", w: 405, h: 860, phone: true, route: "/media/178789", act: openTab(/^(Verlauf|Trends)$/) },
  { id: "p126-detail-links", w: 405, h: 860, phone: true, route: "/media/178789", act: toCard("Links") },
  { id: "d22-detail-unten", w: 1232, h: 800, route: "/media/178789", act: (p) => p.evaluate(() => document.getElementById("main")?.scrollTo(0, 1e6)) },
  { id: "d23-franchise", w: 1232, h: 800, route: "/franchise/178789" },
  { id: "p12-franchise", w: 405, h: 860, phone: true, route: "/franchise/178789" },
  { id: "p13-editor-mehr", w: 405, h: 860, phone: true, route: "/media/178789", act: async (p) => {
    await statusButton(p).click();
    await p.waitForTimeout(400);
    await p.getByRole("button", { name: /^Mehr ·/ }).last().click();
    await p.waitForTimeout(300);
    await p.locator("input[list]").last().focus();
  } },
  { id: "p11-benachrichtigungen", w: 405, h: 860, phone: true, route: "/notifications" },
  { id: "d16-erster-start", w: 1232, h: 800, route: "/", out: true },
  { id: "p9-erster-start", w: 405, h: 860, phone: true, route: "/", out: true },
  { id: "p64-mehr-ohne-konto", w: 405, h: 860, phone: true, route: "/search", out: true, act: (p) => p.getByText("Mehr", { exact: true }).last().click() },
  { id: "d17-erkennung", w: 1232, h: 800, route: "/list", playing: true },
  { id: "p10-erkennung", w: 405, h: 860, phone: true, route: "/list", playing: true },
  { id: "d19-auswahl", w: 1232, h: 800, route: "/list", act: async (p) => {
    await p.getByRole("button", { name: "Auswählen" }).first().click();
    await p.waitForTimeout(300);
    await p.getByRole("checkbox").nth(1).click();
  } },
  { id: "d20-listenansicht", w: 1232, h: 800, route: "/list", act: (p) => p.getByRole("radio", { name: "Liste" }).first().click() },
  { id: "d9-liste-fenster", w: 1536, h: 960, route: "/list" },
  { id: "d9-liste-zeilen", w: 1536, h: 960, route: "/list", act: (p) => p.getByRole("radio", { name: "Miniaturen" }).first().click() },
  { id: "d9-liste-kompakt", w: 1536, h: 960, route: "/list", act: (p) => p.getByRole("radio", { name: "Liste" }).first().click() },
  { id: "p9-liste", w: 405, h: 1400, phone: true, route: "/list" },
  { id: "d18-sync", w: 1232, h: 800, route: "/list", act: (p) => p.getByRole("button", { name: "Details zur Synchronisierung" }).first().click() },
  { id: "d87-sync-gebremst", w: 1232, h: 800, route: "/list", mock: "sync-limited", act: (p) => p.getByRole("button", { name: "Details zur Synchronisierung" }).first().click() },
  { id: "d150-sync-laedt", w: 1232, h: 800, route: "/", mock: "sync-busy", act: (p) => p.waitForTimeout(2500) },
  { id: "d151-stat-uebersicht-1536", w: 1536, h: 900, route: "/stats", mock: "stats-rich" },
  { id: "p111-widget-vorschau", w: 405, h: 1000, phone: true, route: "/settings?pane=appearance&widget=7", mock: "widgets", act: (p) => p.locator(".h-6.w-4").first().scrollIntoViewIfNeeded() },
  { id: "p110-sync-laedt", w: 405, h: 860, phone: true, route: "/", mock: "sync-busy", act: (p) => p.waitForTimeout(2500) },
  { id: "p112-sync-laedt-kopf", w: 405, h: 860, phone: true, route: "/settings", mock: "sync-busy", act: (p) => p.waitForTimeout(2500) },
  { id: "d88-sync-ruhig", w: 1232, h: 800, route: "/list", mock: "sync-idle", act: (p) => p.getByRole("button", { name: "Details zur Synchronisierung" }).first().click() },
  {
    id: "p8-glocke",
    w: 405,
    h: 860,
    phone: true,
    route: "/",
    act: async (p) => {
      await p.getByText("Mehr", { exact: true }).last().click();
      await p.waitForTimeout(600);
      await p.getByRole("button", { name: "Benachrichtigungen" }).first().click();
    },
  },
  {
    id: "p7-bestaetigen",
    w: 405,
    h: 860,
    phone: true,
    route: "/list",
    act: async (p) => {
      await longPress(p, p.locator("[data-media-id]").nth(1));
      await p.waitForTimeout(700);
      await p.getByRole("button", { name: "Von der Liste entfernen" }).click();
    },
  },
];

/** The website's screenshots in English at its sizes: a 1440 × 900 window at 2×, the phone at 3× for 1216 px. */
const RELEASE = () => execFileSync(process.execPath, [path.join(here, "bump-version.mjs"), "--print"], { encoding: "utf8" }).trim();
/** The website shows an evening of the day it is shot on, so the greeting never says it is the middle of the night. */
const EVENING = new Date(new Date().setHours(18, 30, 0, 0));
const site = (file, route, extra = {}) => ({ id: `site-${extra.phone ? "phone" : "desktop"}-${file.replace(/\.png$/, "")}`, file, w: extra.phone ? 405 : 1440, h: extra.phone ? 860 : 900, dpr: extra.phone ? 3 : 2, lang: "en", mock: "sync-idle", at: EVENING, get version() { return RELEASE(); }, route, ...extra });
export const SITE = [
  site("overview.png", "/"),
  site("now-playing.png", "/list", { playing: true }),
  site("anime-grid.png", "/list"),
  site("anime-rows.png", "/list", { act: (p) => p.getByRole("radio", { name: "List" }).first().click() }),
  site("manga-grid.png", "/manga"),
  site("library.png", "/library"),
  site("stats-overview.png", "/stats", { mock: "stats-rich" }),
  site("stats-genres.png", "/stats?tab=genresTags", { mock: "stats-rich" }),
  site("wrapped.png", "/wrapped"),
  site("seasonal.png", "/seasonal"),
  site("calendar.png", "/calendar"),
  site("franchise.png", "/franchise/178789"),
  site("bell.png", "/", { act: (p) => p.getByRole("button", { name: "Notifications" }).first().click() }),
  site("palette.png", "/", { act: async (p) => {
    await p.keyboard.press("Control+k");
    await p.waitForTimeout(500);
    await p.keyboard.type("frieren", { delay: 40 });
  } }),
  site("settings-detection.png", "/settings?pane=detection"),
  site("light-anime-grid.png", "/list", { theme: "light" }),
  site("about.png", "/about"),
  site("overview.png", "/", { phone: true }),
  site("list.png", "/list", { phone: true }),
  site("detail.png", "/media/178789", { phone: true, act: (p) => statusButton(p).click() }),
  site("search.png", "/search", { phone: true, act: async (p) => {
    await p.locator("main input").first().fill("season 2");
    await p.keyboard.press("Enter");
  } }),
  site("more.png", "/", { phone: true, act: (p) => p.getByText("More", { exact: true }).last().click() }),
];

/** Right-clicks a card and picks a row of its menu, for the dialogs an action opens. */
async function fromMenu(page, row) {
  await page.locator("[data-media-id]").nth(2).click({ button: "right" });
  await page.getByRole("menuitem", { name: row }).click();
}

/** Opens an entry's editor on its dates and sets both, the widest the two fields get. */
async function editDates(page) {
  await page.locator("main [data-media-id]").first().dispatchEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
  await page.getByRole("menuitem", { name: /^(Bearbeiten|Edit)$/ }).click();
  await page.getByRole("radio", { name: /^(Daten|Dates)$/ }).click();
  const ends = page.locator('input[type="date"]').last();
  await ends.fill("2026-12-24");
  await ends.blur();
  await ends.scrollIntoViewIfNeeded();
}

/** A held finger, sent as raw touch events: Playwright's own tap lifts at once, and the sheet needs the press. */
async function longPress(page, target) {
  const box = await target.boundingBox();
  // The upper part of a card, clear of the quick buttons along the cover's foot.
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 4 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(650);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** The titles the mock draws with real art, cached on first use and never committed; an id added here is fetched next run. */
const ART = [178789, 135865, 103303, 195516, 176301];
const FONTS = ["roboto", "open-sans"];
/** Real titles in list order: the fixture's three, airing ones for the rest of Watching, then finished ones, none adult. */
const CATALOG = {
  anime: [
    178789, 135865, 103303, 195604, 159042, 189123, 210482, 205909, 212888, 172192, 207191, 206814,
    154587, 182255, 5114, 9253, 11061, 136430, 101348, 19, 20954, 161645, 140439, 101338, 130003, 145064, 21698, 153658,
    125367, 98478, 124194, 131586, 103047, 178788, 171627, 185407, 2904, 4181, 263, 182896, 189046, 17074, 104578, 21,
    116674, 16498, 101922, 113415, 1535, 21087, 20605, 21519, 127230, 101759, 20755, 21507, 21355, 20665, 21234, 140960,
    101921, 105333, 21827, 124080, 4224, 20447, 112151, 1575, 20623, 20464, 97940, 101291, 269, 21459, 1735,
  ],
  manga: [
    118586, 30002, 31706, 30656, 30013, 30001, 30642, 74489, 30025, 65243, 30026, 30003, 86635, 98263, 85135, 140475,
    31133, 119257, 63327, 74347, 105778, 53390, 30021, 105398, 108556, 72451, 106130, 132029, 85143, 100994, 98416,
    101517, 87423, 125828, 87216, 117195, 97852, 120760, 86123, 30011,
  ],
  // The first title's franchise: two earlier seasons, the light novel and a spin-off manga.
  franchise: [166873, 146065, 85470, 146378],
};
/** The people a title's catalog row carries: its leading characters and their Japanese voices, for every portrait. */
const PEOPLE_FIELDS = "characters(perPage: 3, sort: [ROLE, RELEVANCE, ID]) { edges { role node { id name { full native } image { large } } voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full native } image { large } } } }";
const MEDIA_FIELDS = `id type format status episodes chapters volumes duration season seasonYear countryOfOrigin source
  title { romaji english native } coverImage { extraLarge color } bannerImage genres averageScore: weightedScore popularity
  startDate { year month day } nextAiringEpisode { episode timeUntilAiring } studios(isMain: true) { nodes { id name } }`;

async function anilist(query) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
    // The public budget is about thirty a minute; a refusal names its own wait.
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * Number(res.headers.get("retry-after") ?? 60)));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(`screens: AniList answered ${res.status}: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
    return body.data;
  }
}

/** Downloads one image into the cache once and answers its file name, or null for a missing url. */
async function image(url, name) {
  if (!url) return null;
  const file = `${name}${path.extname(new URL(url).pathname) || ".jpg"}`;
  if (!existsSync(path.join(CACHE, file))) writeFileSync(path.join(CACHE, file), Buffer.from(await (await fetch(url)).arrayBuffer()));
  return file;
}

/** Runs the downloads a few at a time, which is fast and stays polite to AniList's image host. */
async function each(items, work, width = 8) {
  const queue = [...items];
  await Promise.all(Array.from({ length: width }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

async function ensureCatalog() {
  const file = path.join(CACHE, "catalog.json");
  const catalog = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { media: {}, cast: null };
  const missing = Object.values(CATALOG).flat().filter((id) => !catalog.media[id]);
  const people = (m) => (m.characters?.edges ?? []).flatMap((e) => [e.node, ...e.voiceActors.slice(0, 1)]);
  for (let at = 0; at < missing.length; at += 10) {
    const ids = missing.slice(at, at + 10);
    const data = await anilist(`{ Page(perPage: 10) { media(id_in: [${ids.join(",")}]) { ${MEDIA_FIELDS} ${PEOPLE_FIELDS} } } }`);
    await each(data.Page.media, async (m) => {
      m.cover = await image(m.coverImage?.extraLarge, `${m.id}-cover`);
      m.banner = m.type === "ANIME" ? await image(m.bannerImage, `${m.id}-banner`) : null;
      for (const p of people(m)) p.file = await image(p.image?.large, `person-${p.id}`);
      catalog.media[m.id] = m;
    });
    console.log(`screens: catalog ${Math.min(at + 10, missing.length)} of ${missing.length}`);
  }
  // The first title's whole first page of cast and staff, for the cast fold and the character and staff pages.
  if (!catalog.cast) {
    const data = await anilist(`{ Media(id: ${CATALOG.anime[0]}) { characters(perPage: 8, sort: [ROLE, RELEVANCE, ID]) { edges { role node { id name { full native } image { large } } voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full native } image { large } } } } staff(perPage: 6, sort: [RELEVANCE, ID]) { edges { role node { id name { full native } image { large } } } } } }`);
    const cast = data.Media;
    const all = [...cast.characters.edges.flatMap((e) => [e.node, ...e.voiceActors.slice(0, 1)]), ...cast.staff.edges.map((e) => e.node)];
    await each(all, async (p) => (p.file = await image(p.image?.large, `person-${p.id}`)));
    catalog.cast = cast;
  }
  catalog.order = CATALOG;
  writeFileSync(file, JSON.stringify(catalog));
}

async function ensureAssets() {
  mkdirSync(path.join(CACHE, "fonts"), { recursive: true });
  const manifest = path.join(CACHE, "assets.json");
  const entries = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : {};
  const missing = ART.filter((id) => !entries[id]);
  if (missing.length) {
    const query = `{ Page(perPage: 10) { media(id_in: [${missing.join(",")}], type: ANIME) { id bannerImage coverImage { extraLarge } } } }`;
    const media = (await anilist(query)).Page?.media ?? [];
    for (const m of media) {
      entries[m.id] = {};
      for (const [kind, url] of [["banner", m.bannerImage], ["cover", m.coverImage?.extraLarge]]) {
        const file = await image(url, `${m.id}-${kind}`);
        if (file) entries[m.id][kind] = file;
      }
    }
    writeFileSync(manifest, JSON.stringify(entries, null, 1));
  }
  await ensureCatalog();
  for (const family of FONTS) {
    for (const weight of [400, 500, 600, 700]) {
      const file = path.join(CACHE, "fonts", `${family}-latin-${weight}-normal.woff2`);
      if (existsSync(file)) continue;
      const url = `https://cdn.jsdelivr.net/npm/@fontsource/${family}/files/${family}-latin-${weight}-normal.woff2`;
      writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
    }
  }
}

/** Roboto stands in for Android's face and Open Sans for Segoe UI, which Linux lacks; both are close in metrics. */
const fontCss = (phone) => {
  const [family, file] = phone ? ["Roboto", "roboto"] : ["Open Sans", "open-sans"];
  const faces = [400, 500, 600, 700].map((w) => `@font-face { font-family: "${family}"; font-weight: ${w}; src: url("/scripts/screens/.cache/fonts/${file}-latin-${w}-normal.woff2"); }`);
  return `${faces.join(" ")} :root { --font-sans: "${family}", sans-serif; }`;
};

async function startVite() {
  // A server already there may serve another worktree, whose pictures would pass for this one's.
  if (await fetch(BASE).then(() => true, () => false)) throw new Error(`screens: ${BASE} is taken; set SCREENS_PORT to a free port`);
  const vite = spawn(process.execPath, [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "--config", path.join(DIR, "vite.config.ts")], { cwd: ROOT, stdio: "ignore" });
  process.on("exit", () => vite.kill());
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`screens: the dev server did not come up at ${BASE}`);
}

async function launch() {
  const { chromium } = await import("playwright-core").catch(() => {
    throw new Error("screens: playwright-core is missing; run npm install");
  });
  return chromium.launch({ executablePath: CHROMIUM });
}

const urlFor = (s, style, theme, still) => {
  const [mode, contrast] = theme.startsWith("hc-") ? [theme.slice(3), "more"] : [theme, ""];
  const q = new URLSearchParams({ style, theme: mode, contrast, android: s.phone ? "1" : "", out: s.out ? "1" : "", playing: s.playing ? "1" : "", mock: s.mock ?? "", route: s.route, version: s.version ?? "", lang: s.lang ?? flag("--lang", "de"), still: still ? "1" : "", festive: s.festive ? "1" : "" });
  return `${BASE}?${q}`;
};

/** Opens one screen, waits for its images and fonts, performs its action, and returns the page and what went wrong. */
async function open(browser, s, style, theme, { still = false, video } = {}) {
  const context = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: video ? 1 : (s.dpr ?? 2), hasTouch: !!s.phone, isMobile: !!s.phone, ...(video ? { recordVideo: { dir: video, size: { width: s.w, height: s.h } } } : {}) });
  // A seeded random, so the Overview's drawn greeting is the same line on every run and a pixel hash holds.
  await context.addInitScript(() => {
    let seed = 1;
    Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  });
  if (s.birthday) await context.addInitScript((day) => localStorage.setItem("karasu-birthday", day), s.birthday);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  if (still || s.at) await page.clock.setFixedTime(still ? CLOCK : s.at);
  // Generous: a cold dev server generates the whole stylesheet before the first page can settle.
  await page.goto(urlFor(s, style, theme, still), { waitUntil: "networkidle", timeout: 180_000 });
  await page.addStyleTag({ content: fontCss(s.phone) });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(700);
  if (s.act && !video) {
    await s.act(page).catch((e) => errors.push(`act: ${e.message.split("\n")[0]}`));
    await page.waitForTimeout(900);
  }
  const unknown = await page.evaluate(() => window.__unknown ?? []);
  return { context, page, errors, unknown };
}

function selected() {
  const only = flag("--only", "").split(",").filter(Boolean);
  return [...SCREENS, ...SITE].filter((s) => only.length > 0 || !s.id.startsWith("site-")).filter((s) => only.length === 0 || only.includes(s.id));
}

async function shoot() {
  const out = path.join(OUT, "shots");
  mkdirSync(out, { recursive: true });
  const browser = await launch();
  const report = [];
  for (const s of selected()) {
    for (const theme of list("--themes", "dark")) {
      for (const style of list("--styles", "")) {
        const { context, page, errors, unknown } = await open(browser, s, style, theme);
        const name = `${style || "heute"}-${theme}-${s.id}`;
        await page.screenshot({ path: path.join(out, `${name}.png`) });
        // A page that scrolls sideways can look fine in a still, so every shot reports it; `overflow` says why.
        const sideways = await page.evaluate(() => {
          const main = document.querySelector("main");
          // A page that scrolls its own div hides its overflow from <main>, so each of those counts as well.
          return main ? Math.max(...[main, ...main.querySelectorAll(".overflow-y-auto")].map((b) => b.scrollWidth - b.clientWidth)) : 0;
        });
        // A hit-area is an ::after sized by its positioned ancestor, so on a static element it is the whole page's.
        const unanchored = await page.evaluate(() => [...document.querySelectorAll('[class*="hit-area"]')].filter((el) => getComputedStyle(el).position === "static").length);
        // Under the pseudo-locale every translated text is bracketed, so a bare one on screen skipped `t()`.
        const bare =
          (s.lang ?? flag("--lang", "de")) === "qps"
            ? await page.evaluate(() => {
                const found = new Set();
                const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                  const text = n.textContent.trim();
                  const inside = n.parentElement?.closest("[data-media-title], [data-media-id], svg, script, style");
                  if (/[A-Za-z]{3}/.test(text) && !/[⟦⟧]/.test(text) && !inside) found.add(text.slice(0, 80));
                }
                return [...found];
              })
            : [];
        report.push({ name, errors, unknown, sideways, unanchored, bare });
        const problems = [...errors, ...unknown.map((u) => `unmocked ${u}`), ...(sideways > 0 ? [`<main> or a scroller in it scrolls ${sideways}px sideways`] : []), ...(unanchored > 0 ? [`${unanchored} hit-area element(s) with no position of their own`] : [])];
        if (problems.length) console.log(`${name}: ${problems.join("; ")}`);
        await context.close();
      }
    }
  }
  writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 1));
  await browser.close();
  console.log(`screens: ${report.length} shot(s) in ${path.relative(ROOT, out)}`);
}

async function hash() {
  const browser = await launch();
  const hashes = {};
  for (const s of selected()) {
    for (const theme of list("--themes", "dark,light")) {
      const { context, page } = await open(browser, s, flag("--style", ""), theme, { still: true });
      hashes[`${theme}-${s.id}`] = createHash("sha256").update(await page.screenshot()).digest("hex").slice(0, 16);
      await context.close();
    }
  }
  await browser.close();
  const against = flag("--compare", "");
  if (against) {
    const before = JSON.parse(readFileSync(against, "utf8"));
    const changed = Object.keys(before).filter((k) => before[k] !== hashes[k]);
    for (const k of changed) console.log(`changed: ${k}`);
    console.log(`screens: ${changed.length} of ${Object.keys(before).length} screen(s) changed`);
    process.exit(changed.length ? 1 : 0);
  }
  const file = flag("--out", path.join(OUT, "hashes.json"));
  writeFileSync(file, JSON.stringify(hashes, null, 1));
  console.log(`screens: ${Object.keys(hashes).length} hash(es) in ${path.relative(ROOT, file)}`);
}

/** Pinch zoom is off on purpose (the interface size is the one zoom), and a menu or the skip link has no landmark to be in. */
const AXE_OFF = { "meta-viewport": { enabled: false }, region: { enabled: false } };

/** Grades each screen with axe where there is a layout, so contrast, landmarks and headings count, unlike in jsdom. */
async function a11y() {
  const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  let browser = await launch();
  const found = new Map();
  const screens = selected();
  for (const s of screens) {
    for (const theme of list("--themes", "dark")) {
      const grade = async () => {
        const { context, page } = await open(browser, s, "", theme, { still: true });
        await page.evaluate(axe);
        const rows = await page.evaluate(async (off) => {
          const { violations: v } = await window.axe.run(document, { resultTypes: ["violations"], rules: off });
          return v.flatMap((r) => r.nodes.map((n) => ({ rule: r.id, html: n.html.slice(0, 220), why: n.failureSummary?.split("\n").slice(1, 3).map((l) => l.trim()).join(" ") ?? r.help })));
        }, AXE_OFF);
        await context.close();
        return rows;
      };
      // Chromium can end itself over a run this long; the screen it died on is graded once more in a new one.
      const violations = await grade().catch(async (e) => {
        if (browser.isConnected()) throw e;
        browser = await launch();
        return grade();
      });
      for (const v of violations) {
        // One control drawn a hundred times is one finding; its own words and numbers are what differ.
        const key = `${v.rule} ${v.html.replace(/(aria-label|title|id|href|src|style|alt|aria-[a-z]+)="[^"]*"/g, "").replace(/>[^<]*</g, "><").replace(/\d+/g, "#").slice(0, 160)}`;
        const row = found.get(key) ?? { ...v, count: 0, where: new Set() };
        row.count++;
        row.where.add(`${s.id}/${theme}`);
        found.set(key, row);
      }
    }
  }
  await browser.close();
  for (const r of [...found.values()].sort((a, b) => a.rule.localeCompare(b.rule) || b.count - a.count)) {
    console.log(`${r.rule} x${r.count} in ${r.where.size} (${[...r.where].slice(0, 3).join(", ")})\n  ${r.html}\n  ${r.why}`);
  }
  console.log(`screens: ${found.size} accessibility finding(s) over ${screens.length} screen(s)`);
  process.exit(found.size ? 1 : 0);
}

/** Each screen's sideways overflow: how far `<main>` or a scroller in it reaches past its width, and what pushes it. */
async function overflow() {
  const browser = await launch();
  const screens = selected();
  let failed = 0;
  for (const s of screens) {
    const { context, page } = await open(browser, s, "", "dark", { still: true });
    const found = await page.evaluate(() => {
      const main = document.querySelector("main");
      if (!main) return null;
      // A page that scrolls its own div hides its overflow from <main>, so the widest of all of them is measured.
      const widthOver = (b) => b.scrollWidth - b.clientWidth;
      const box = [main, ...main.querySelectorAll(".overflow-y-auto")].reduce((a, b) => (widthOver(b) > widthOver(a) ? b : a));
      const by = () => widthOver(box);
      const over = by();
      if (over <= 0) return null;
      const edge = box.getBoundingClientRect().right;
      // A box below the scroller that clips its overflow cannot widen it, so only elements nothing clips are suspects.
      const clipped = (el) => {
        for (let up = el.parentElement; up && up !== box; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
        return false;
      };
      const past = [...box.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > edge + 0.5 && !clipped(el));
      const deepest = past.filter((el) => !past.some((o) => o !== el && el.contains(o))).slice(0, 8);
      const name = (el) => [el.tagName.toLowerCase(), ...String(el.className?.baseVal ?? el.className ?? "").split(/\s+/).filter(Boolean).slice(0, 5)].join(".");
      // Removing a suspect and measuring again is the proof; a reach past the edge alone can be paint the layout never counts.
      const culprits = deepest.map((el) => {
        const before = el.style.display;
        el.style.setProperty("display", "none", "important");
        const without = by();
        el.style.display = before;
        return { name: name(el), freed: over - Math.max(0, without) };
      });
      return { over, culprits, where: box === main ? "<main>" : `an overflow-y-auto ${box.tagName.toLowerCase()} in <main>` };
    });
    await context.close();
    if (!found) continue;
    failed++;
    const proven = found.culprits.filter((c) => c.freed > 0);
    const shown = (proven.length ? proven : found.culprits).map((c) => (c.freed > 0 ? `${c.name} (${c.freed}px)` : c.name));
    console.log(`${s.id}: ${found.where} scrolls ${found.over}px sideways; ${proven.length ? "" : "suspects "}${shown.join("; ") || "nothing named"}`);
  }
  await browser.close();
  console.log(`screens: ${failed} of ${screens.length} screen(s) overflow`);
  process.exit(failed ? 1 : 0);
}

async function clip() {
  const out = path.join(OUT, "clips");
  mkdirSync(out, { recursive: true });
  const browser = await launch();
  const styles = list("--styles", "");
  const phone = SCREENS.find((s) => s.id === "p2-detail");
  for (const style of styles) {
    const { context, page } = await open(browser, phone, style, "dark", { video: out });
    for (let round = 0; round < 2; round++) {
      await statusButton(page).click();
      await page.waitForTimeout(1300);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(900);
    }
    await page.getByText("Mehr", { exact: true }).last().click();
    await page.waitForTimeout(1300);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(900);
    const video = page.video();
    await context.close();
    renameSync(await video.path(), path.join(out, `${style || "heute"}.webm`));
  }
  // The side-by-side is the clips played at once in a page and recorded again, since the bundled ffmpeg cannot tile.
  const cells = styles.map((s) => `<figure><figcaption>${s || "heute"}</figcaption><video src="${pathToFileURL(path.join(out, `${s || "heute"}.webm`)).href}" muted preload="auto"></video></figure>`);
  const page = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#e9ebef;font-family:sans-serif;padding:14px;display:flex;gap:14px}figure{margin:0}figcaption{font:bold 17px sans-serif;margin:0 0 6px}video{width:300px;height:637px;border-radius:6px;display:block}</style>${cells.join("")}`;
  writeFileSync(path.join(out, "side-by-side.html"), page);
  const size = { width: 20 + styles.length * 314, height: 700 };
  const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
  const tab = await context.newPage();
  await tab.goto(pathToFileURL(path.join(out, "side-by-side.html")).href);
  await tab.waitForFunction(() => [...document.querySelectorAll("video")].every((v) => v.readyState >= 3));
  const ms = await tab.evaluate(async () => {
    const videos = [...document.querySelectorAll("video")];
    await Promise.all(videos.map((v) => v.play()));
    return Math.max(...videos.map((v) => (Number.isFinite(v.duration) ? v.duration : 12))) * 1000;
  });
  await tab.waitForTimeout(Math.min(ms, 16000) + 400);
  const video = tab.video();
  await context.close();
  renameSync(await video.path(), path.join(out, "side-by-side.webm"));
  await browser.close();
  console.log(`screens: clips in ${path.relative(ROOT, out)}`);
}

/** A labelled grid from a spec: name, title, subtitle, columns, cellWidth, rows of `{ label, cells }`, notes. */
async function board() {
  const spec = JSON.parse(readFileSync(rest[0], "utf8"));
  const out = path.join(OUT, "boards");
  mkdirSync(out, { recursive: true });
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const img = (c) => `<figure><img src="${pathToFileURL(path.join(OUT, "shots", `${c.img}.png`)).href}" style="width:${c.width ?? spec.cellWidth}px">${c.caption ? `<figcaption>${esc(c.caption)}</figcaption>` : ""}</figure>`;
  const rows = spec.rows.map((r) => `<tr><td class="row">${esc(r.label)}</td>${r.cells.map((c) => `<td>${img(c)}</td>`).join("")}</tr>`);
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#e9ebef;font-family:"DejaVu Sans",sans-serif;color:#111;padding:28px;width:max-content}h1{font-size:26px;margin:0 0 6px}p{margin:0 0 18px;font-size:15px;color:#444;max-width:1400px;line-height:1.45}table{border-collapse:separate;border-spacing:16px 0}th{font-size:20px;text-align:left;padding:0 0 8px}td{vertical-align:top;padding:0 0 18px}td.row{font-size:15px;font-weight:bold;writing-mode:vertical-rl;transform:rotate(180deg);text-align:center;padding:0 6px 18px 0;color:#333}figure{margin:0}img{display:block;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.25)}figcaption{font-size:13px;color:#333;margin-top:6px}.notes{margin-top:8px;font-size:14px;color:#333;line-height:1.5}</style>
<h1>${esc(spec.title)}</h1><p>${esc(spec.subtitle)}</p><table><tr><th></th>${spec.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${rows.join("")}</table>${spec.notes ? `<div class="notes">${spec.notes.map((n) => `<div>${n}</div>`).join("")}</div>` : ""}`;
  const file = path.join(out, `${spec.name}.html`);
  writeFileSync(file, html);
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.screenshot({ path: path.join(out, `${spec.name}.png`), fullPage: true });
  await browser.close();
  console.log(path.relative(ROOT, path.join(out, `${spec.name}.png`)));
}

/** Shoots the website's set straight into `site/captures/`, where `process-screenshots.mjs` reads it. */
async function siteShots() {
  const browser = await launch();
  const only = flag("--only", "").split(",").filter(Boolean);
  let problems = 0;
  for (const s of SITE.filter((r) => only.length === 0 || only.includes(r.id))) {
    const { context, page, errors, unknown } = await open(browser, s, "", s.theme ?? "dark");
    const dir = path.join(ROOT, "site", "captures", s.phone ? "phone" : "desktop");
    mkdirSync(dir, { recursive: true });
    // A shot shows the app at rest: the loading line gone, and every scene that ends has ended.
    await page.waitForTimeout(2500);
    await page
      .waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running" || x.effect?.getTiming().iterations === Infinity), null, { timeout: 8000 })
      .catch(() => console.log(`${s.id}: still moving after ten seconds`));
    await page.screenshot({ path: path.join(dir, s.file) });
    const found = [...errors, ...unknown.map((u) => `unmocked ${u}`)];
    if (found.length) {
      problems++;
      console.log(`${s.id}: ${found.join("; ")}`);
    }
    await context.close();
  }
  await browser.close();
  console.log(`screens: the website's shots in site/captures, ${problems} with problems`);
}

const COMMANDS = { shoot, hash, overflow, a11y, clip, board, site: siteShots };
if (!COMMANDS[command]) {
  console.error(`screens: unknown command "${command ?? ""}"; one of ${Object.keys(COMMANDS).join(", ")}`);
  process.exit(2);
}
if (command !== "board") {
  await ensureAssets();
  await startVite();
}
await COMMANDS[command]();
process.exit(0);
