import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NowPlaying, ScrobbleState } from "@/stores/nowPlaying";
import { idleScrobble, nowPlaying } from "@/test/fixtures";

const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>());
const backend = vi.hoisted(() => ({
  getNowPlaying: vi.fn((): Promise<unknown> => Promise.resolve(null)),
  getScrobbleState: vi.fn((): Promise<unknown> => Promise.resolve(null)),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, on: (event: { payload: unknown }) => void) => {
    heard.set(name, on);
    return Promise.resolve(() => {});
  },
}));
vi.mock("@/api/anilist", () => ({ isTauri: true }));
vi.mock("@/api/tauri", () => ({ commands: backend, unwrap: (p: unknown) => p }));

const say = (name: string, payload: unknown) => heard.get(name)?.({ payload });

/** A store as a fresh page has it, before `init`. */
async function freshStore(playing: NowPlaying | null = null, session: ScrobbleState = idleScrobble()) {
  vi.resetModules();
  heard.clear();
  backend.getNowPlaying.mockResolvedValue(playing);
  backend.getScrobbleState.mockResolvedValue(session);
  return (await import("@/stores/nowPlaying")).useNowPlaying;
}

const gap = idleScrobble({
  phase: "blocked",
  reason: { code: "episodeGap", episode: 5, progress: 2 },
  forceable: true,
  mediaId: 1,
  episode: 5,
});

describe("the session a page starts with", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is fetched, so a reload keeps the reason and the buttons", async () => {
    const store = await freshStore(nowPlaying(), gap);
    await store.getState().init();
    expect(store.getState().scrobble).toEqual(gap);
  });

  it("does not take the place of one that arrived meanwhile", async () => {
    const store = await freshStore(nowPlaying(), gap);
    const newer = idleScrobble({ phase: "updating", mediaId: 1, episode: 5 });
    backend.getScrobbleState.mockImplementation(() => {
      say("scrobble-state", newer);
      return Promise.resolve(gap);
    });
    await store.getState().init();
    expect(store.getState().scrobble).toEqual(newer);
  });

  it("does not bring back a title that ended meanwhile", async () => {
    const store = await freshStore();
    backend.getNowPlaying.mockImplementation(() => {
      say("now-playing", null);
      return Promise.resolve(nowPlaying());
    });
    await store.getState().init();
    expect(store.getState().current).toBeNull();
  });
});

describe("the card's session is about the title it names", () => {
  const counting = idleScrobble({ phase: "watching", forceable: true, mediaId: 1, episode: 5, updateAtMs: 9, armedAtMs: 1 });
  const unknown = nowPlaying({ mediaId: null, matchedTitle: null, episode: 1, sourceEpisode: 1, parsedTitle: "Other" });

  async function counted() {
    const store = await freshStore(nowPlaying(), counting);
    await store.getState().init();
    return store;
  }

  it("goes quiet under a title Karasu cannot match", async () => {
    const store = await counted();
    say("now-playing", unknown);
    expect(store.getState().scrobble).toEqual(idleScrobble());
  });

  it("goes quiet under another episode, and stays so when the held session changes", async () => {
    const store = await counted();
    say("now-playing", nowPlaying({ episode: null, sourceEpisode: null }));
    say("scrobble-state", { ...counting, asks: true });
    expect(store.getState().scrobble).toEqual(idleScrobble());
  });

  it("comes back with its title, through a pause that reports nothing too", async () => {
    const store = await counted();
    say("now-playing", unknown);
    say("now-playing", null);
    expect(store.getState().scrobble).toEqual(counting);
    say("now-playing", nowPlaying());
    expect(store.getState().scrobble).toEqual(counting);
  });
});
