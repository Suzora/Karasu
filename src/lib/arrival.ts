const DAY_KEY = "karasu-crow-day";
const GREETED_KEY = "karasu-greeted";

/** The playback last announced, so a card that mounts again on another screen does not announce it twice. */
let announced: string | null = null;

/** One episode of one title; null while the match is still open, which is nothing to announce yet. */
export function arrivalKey(playing: { mediaId: number | null; episode: number | null } | null): string | null {
  return playing?.mediaId == null ? null : `${playing.mediaId}:${playing.episode ?? ""}`;
}

export const isAnnounced = (key: string | null): boolean => key === null || key === announced;

export function announce(key: string): void {
  announced = key;
}

/** The user's own calendar day, so the crow comes back after midnight and not at some UTC hour. */
export function localDay(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** True once per day, and that call spends it. */
export function claimCrow(now = new Date()): boolean {
  try {
    if (localStorage.getItem(DAY_KEY) === localDay(now)) return false;
    localStorage.setItem(DAY_KEY, localDay(now));
    return true;
  } catch {
    // Without storage the day cannot be remembered, and a crow at every episode is the wrong guess.
    return false;
  }
}

export function wasGreeted(): boolean {
  try {
    return localStorage.getItem(GREETED_KEY) !== null;
  } catch {
    return true;
  }
}

export function markGreeted(): void {
  try {
    localStorage.setItem(GREETED_KEY, "1");
  } catch {
    // `wasGreeted` already answers true where storage throws.
  }
}
