import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { displayTitle, type MediaListEntry } from "@/api/types";
import { isBlocked, shouldBlur } from "@/lib/contentFilter";
import { countdown } from "@/lib/format";
import { greetingKey } from "@/lib/overview";
import { eventOn } from "@/lib/events";
import { greetingLang, loadEventGreetings, loadGreetings, loadedEventGreetings, loadedGreetings } from "@/lib/greetings/load";
import { allLines, candidates, eventLines, fillGreeting, greetingFacts, pickGreeting, RECENT_SIZE, type PickedLine } from "@/lib/greetings/pick";
import { useBirthday } from "@/stores/birthday";
import { useContentFilter } from "@/stores/contentFilter";

const RECENT_KEY = "karasu-greeting-recent";
const SEEN_KEY = "karasu-overview-seen";
const DAY_MS = 86_400_000;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function readSeen(): number | null {
  try {
    const at = Number(localStorage.getItem(SEEN_KEY));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

/** One greeting per visit of the Overview, never one just shown; a festive day draws from its own lines alone. */
export function useGreeting(name: string | null, anime: MediaListEntry[], manga: MediaListEntry[]): string {
  const { t, i18n } = useTranslation();
  const lang = greetingLang(i18n.language);
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const [now] = useState(() => new Date());
  const [seen] = useState(readSeen);
  const birthday = useBirthday((s) => s.birthday);
  const [event] = useState(() => eventOn(now, birthday));

  const loaded = (): PickedLine[] | null => {
    const festive = event && loadedEventGreetings(lang);
    if (event) return festive ? eventLines(festive, event) : null;
    const catalogue = loadedGreetings(lang);
    return catalogue ? allLines(catalogue) : null;
  };
  const load = async (): Promise<PickedLine[]> =>
    event ? eventLines(await loadEventGreetings(lang), event) : allLines(await loadGreetings(lang));

  const draw = (lines: PickedLine[]) => {
    const awayDays = seen == null ? 0 : Math.floor((now.getTime() - seen) / DAY_MS);
    const nameable = (e: MediaListEntry) => !isBlocked(e.media, level) && !shouldBlur(e.media, level, blurAdult);
    const facts = greetingFacts(anime, manga, now, awayDays, (e) => displayTitle(e.media.title), nameable);
    const ctx = { now, named: name != null, facts };
    const picked = pickGreeting(candidates(lines, ctx), readRecent(), Math.random);
    return picked && { id: picked.id, text: fillGreeting(picked, ctx, name, (s) => countdown(s, t)) };
  };

  // Drawn once per mount, so a re-render or a list refresh never swaps the line under the reader.
  const [greeting, setGreeting] = useState(() => {
    const lines = loaded();
    return lines ? draw(lines) : null;
  });

  useEffect(() => {
    if (greeting) return;
    let live = true;
    load().then(
      (lines) => live && setGreeting(draw(lines)),
      () => {},
    );
    return () => {
      live = false;
    };
    // The draw happens once; later list or filter changes must not trigger a second one.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [greeting, lang]);

  useEffect(() => {
    if (!greeting) return;
    try {
      const recent = [greeting.id, ...readRecent().filter((id) => id !== greeting.id)].slice(0, RECENT_SIZE);
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
    } catch {
      // A storage that refuses only costs the next visit its memory of this line.
    }
  }, [greeting]);

  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, String(now.getTime()));
    } catch {
      // Without storage every visit simply reads as the first.
    }
  }, [now]);

  return greeting?.text ?? t(greetingKey(now.getHours(), name != null), { name });
}
