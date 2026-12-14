import { describe, expect, it } from "vitest";
import type { InFlightRequest } from "@/api/bindings";
import type { RequestLogEntry, SyncStatus } from "@/api/types";
import { advanceBurst, LINGER_MS, progressView, SHOW_AFTER_MS, type Burst } from "./syncProgress";

const quiet = { remaining: 24, limit: 30, observedAgoMs: 1_200, throttledForMs: null, throttleKind: null };

const done = (seq: number): RequestLogEntry => ({
  seq, source: "list", operation: "Page", startedAgoMs: 0, durationMs: 300, pacedMs: 0, status: 200, remainingAfter: 20, outcome: "ok",
});

const asking = (source: string, startedAgoMs = 100, waiting = false): InFlightRequest => ({ source, startedAgoMs, waiting });

const status = (over: Partial<SyncStatus> = {}): SyncStatus => ({
  connected: true,
  draining: false,
  queued: [],
  recent: [],
  traffic: { sources: [], throttled: 0, remaining: null, limit: null },
  rate: quiet,
  inFlight: [],
  upcoming: [],
  lists: [],
  ...over,
});

/** Feeds the readings in order, the way the poll does, and returns the burst after the last. */
function run(readings: Array<[number, SyncStatus]>): Burst | null {
  return readings.reduce<Burst | null>((b, [now, s]) => advanceBurst(b, s, now), null);
}

describe("advanceBurst", () => {
  it("starts nothing while AniList is quiet", () => {
    expect(advanceBurst(null, status({ recent: [done(4)] }), 0)).toBeNull();
  });

  it("counts from the newest finished request when work begins", () => {
    const b = advanceBurst(null, status({ recent: [done(4)], inFlight: [asking("list"), asking("feed")] }), 0);
    expect(b).toMatchObject({ fromSeq: 4, total: 2 });
  });

  /** The total only grows, so the bar never runs backwards when a screen asks for one more thing. */
  it("grows the total as more requests join and never shrinks it", () => {
    const b = run([
      [0, status({ recent: [done(4)], inFlight: [asking("list"), asking("feed")] })],
      [1_000, status({ recent: [done(5), done(4)], inFlight: [asking("feed"), asking("airing"), asking("birthdays")] })],
      [2_000, status({ recent: [done(7), done(6), done(5)], inFlight: [asking("birthdays")] })],
    ]);
    expect(b?.total).toBe(4);
  });

  it("lingers on a finished burst, then lets it go", () => {
    const busy = status({ recent: [done(1)], inFlight: [asking("list")] });
    const after = status({ recent: [done(2), done(1)] });
    expect(run([[0, busy], [1_000, after]])).not.toBeNull();
    expect(run([[0, busy], [1_000, after], [1_000 + LINGER_MS, after]])).toBeNull();
  });

  /** A gap of one poll between two sequential requests is one burst, not two that each restart at zero. */
  it("keeps counting when work resumes inside the linger", () => {
    const b = run([
      [0, status({ recent: [done(1)], inFlight: [asking("list")] })],
      [1_000, status({ recent: [done(2), done(1)] })],
      [1_500, status({ recent: [done(2), done(1)], inFlight: [asking("feed")] })],
    ]);
    expect(b).toMatchObject({ fromSeq: 1, total: 2, idleSince: null });
  });

  it("starts over at a fresh count once the last burst has gone", () => {
    const b = run([
      [0, status({ recent: [done(1)], inFlight: [asking("list")] })],
      [1_000, status({ recent: [done(2), done(1)] })],
      [1_000 + LINGER_MS, status({ recent: [done(2), done(1)] })],
      [9_000, status({ recent: [done(2), done(1)], inFlight: [asking("feed")] })],
    ]);
    expect(b).toMatchObject({ fromSeq: 2, total: 1 });
  });

  it("dates the burst from its oldest request, not from the poll that saw it", () => {
    const b = advanceBurst(null, status({ inFlight: [asking("list", 900), asking("feed", 200)] }), 10_000);
    expect(b?.startedAt).toBe(9_100);
  });
});

describe("progressView", () => {
  it("shows nothing without a burst", () => {
    expect(progressView(null, status())).toBeNull();
  });

  /** A single request that answers at once is no news; the bar would only flicker. */
  it("hides a lone fast request", () => {
    const s = status({ inFlight: [asking("list", 100)] });
    const b = advanceBurst(null, s, 0);
    expect(progressView(b, s)).toBeNull();
  });

  it("shows a lone request once it has taken long enough", () => {
    const s = status({ inFlight: [asking("list", SHOW_AFTER_MS)] });
    const b = advanceBurst(null, s, 0);
    expect(progressView(b, s)).toMatchObject({ phase: "working", done: 0, total: 1, source: "list" });
  });

  it("shows a burst of several at once, with the share answered", () => {
    const first = status({ recent: [done(4)], inFlight: [asking("list"), asking("feed"), asking("airing"), asking("bell")] });
    const later = status({ recent: [done(5), done(4)], inFlight: [asking("feed"), asking("airing"), asking("bell")] });
    const b = run([[0, first], [1_000, later]]);
    expect(progressView(b, later)).toMatchObject({ phase: "working", done: 1, total: 4, fill: 0.25 });
  });

  it("names the oldest request on the wire, not one still held back", () => {
    const s = status({ inFlight: [asking("airing", 5_000, true), asking("list", 3_000), asking("feed", 2_000)] });
    expect(progressView(advanceBurst(null, s, 0), s)?.source).toBe("list");
  });

  it("says the app is waiting on the budget when every request is held back", () => {
    const s = status({
      rate: { ...quiet, throttledForMs: 4_000, throttleKind: "preflight" },
      inFlight: [asking("feed", 2_000, true), asking("airing", 1_000, true)],
    });
    expect(progressView(advanceBurst(null, s, 0), s)).toMatchObject({ phase: "waiting", waitMs: 4_000 });
  });

  it("puts AniList's own wait first", () => {
    const s = status({
      rate: { ...quiet, throttledForMs: 38_000, throttleKind: "retryAfter" },
      inFlight: [asking("feed", 2_000, true), asking("list", 1_000)],
    });
    expect(progressView(advanceBurst(null, s, 0), s)).toMatchObject({ phase: "limited", waitMs: 38_000 });
  });

  it("fills the bar when the burst has finished", () => {
    const busy = status({ recent: [done(1)], inFlight: [asking("list"), asking("feed")] });
    const after = status({ recent: [done(3), done(2), done(1)] });
    const b = run([[0, busy], [1_000, after]]);
    expect(progressView(b, after)).toMatchObject({ phase: "done", done: 2, total: 2, fill: 1 });
  });

  it("never reports a finished burst that was never shown", () => {
    const busy = status({ recent: [done(1)], inFlight: [asking("list", 100)] });
    const after = status({ recent: [done(2), done(1)] });
    const b = run([[0, busy], [500, after]]);
    expect(progressView(b, after)).toBeNull();
  });

  it("counts a drain's saves as work", () => {
    const s = status({ draining: true, inFlight: [asking("drain", 2_000)] });
    expect(progressView(advanceBurst(null, s, 0), s)?.phase).toBe("working");
  });
});
