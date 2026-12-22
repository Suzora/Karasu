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
