import type { ListEntryStub } from "@/api/queries";
import type { SaveEntryInput } from "@/api/types";
import { entryFromEcho } from "@/lib/listEcho";

/** A shown copy of an entry while saves of it are out, whose answers may come in any order or not at all. */

export type EntryFields = Partial<Omit<SaveEntryInput, "mediaId">>;

const FIELDS = ["status", "progress", "score", "repeat", "notes"] as const;
type Field = (typeof FIELDS)[number];

/** Where the copy is shown; `owner` and `key` name it, so every writer of one copy shares what is out. */
export interface EntryHome {
  owner: object;
  key: string;
  /** Null when the copy says there is no entry, undefined when nothing is shown at all. */
  read: () => ListEntryStub | null | undefined;
  write: (entry: ListEntryStub) => void;
}

/** One save on its way, to be answered exactly once. */
export interface SentSave {
  /** Taken, or queued without an echo; `make` supplies the entry a first add made when the echo names none. */
  land: (echo: unknown, make?: () => ListEntryStub) => void;
  fail: () => void;
}

interface Out {
  turn: number;
  sentAt: number;
  patch: EntryFields;
}

interface Ledger {
  /** The entry as last known to be saved. */
  saved: ListEntryStub | null;
  out: Out[];
  /** Shown already and not sent yet, so newer than anything out. */
  waiting: EntryFields;
  clock: number;
  turns: number;
  /** When a field of `saved` was last learnt, and by which save that named it. */
  learnt: Partial<Record<Field, number>>;
  namedBy: Partial<Record<Field, number>>;
}

const ledgers = new WeakMap<object, Map<string, Ledger>>();

/** The stub with the fields a save names; an absent key leaves its field alone. */
export function patchStub(stub: ListEntryStub, patch: EntryFields): ListEntryStub {
  const named = FIELDS.filter((f) => patch[f] !== undefined).map((f) => [f, patch[f]]);
  return { ...stub, ...Object.fromEntries(named) };
}

const same = (a: ListEntryStub | null, b: ListEntryStub | null) =>
  a === b || (a !== null && b !== null && a.id === b.id && FIELDS.every((f) => a[f] === b[f]));

const view = (l: Ledger): ListEntryStub | null =>
  l.saved && [...l.out.map((o) => o.patch), l.waiting].reduce(patchStub, l.saved);

/** Category scores move the overall score without naming its value, which only the answer knows. */
const names = (patch: EntryFields, f: Field) => patch[f] !== undefined || (f === "score" && patch.advancedScores !== undefined);

function learn(l: Ledger, fields: readonly Field[]) {
  l.clock += 1;
  for (const f of fields) l.learnt[f] = l.clock;
}

/** Runs one step on the copy's ledger and shows the outcome; a ledger with nothing out and nothing waiting is dropped. */
function step(home: EntryHome, act: (l: Ledger) => void) {
  const mine = ledgers.get(home.owner) ?? new Map<string, Ledger>();
  ledgers.set(home.owner, mine);
  const shown = home.read();
  let l = mine.get(home.key);
  if (!l) {
    l = { saved: shown ?? null, out: [], waiting: {}, clock: 0, turns: 0, learnt: {}, namedBy: {} };
    mine.set(home.key, l);
  } else if (shown !== undefined) {
    // A refetch or a removal has written past the ledger, so what differs is newer knowledge of the saved entry.
    const expected = view(l);
    if (shown === null || !l.saved || !expected) {
      if (shown !== expected) {
        l.saved = shown;
        learn(l, FIELDS);
      }
    } else {
      const moved = FIELDS.filter((f) => shown[f] !== expected[f]);
      if (moved.length) {
        l.saved = { ...l.saved, ...Object.fromEntries(moved.map((f) => [f, shown[f]])) };
        learn(l, moved);
      }
    }
  }
  act(l);
  const next = view(l);
  if (next && !same(next, shown ?? null)) home.write(next);
  if (l.out.length === 0 && Object.keys(l.waiting).length === 0) mine.delete(home.key);
}

/** For tests: every save still out of this owner's copies is forgotten. */
export function forgetSaves(owner: object): void {
  ledgers.delete(owner);
}

/** Shows an edit that is held back for a pause, and keeps it over every answer until `sendEntry` takes it along. */
export function holdEntry(home: EntryHome, patch: EntryFields): void {
  step(home, (l) => {
    l.waiting = { ...l.waiting, ...patch };
  });
}

/** Shows a save as it goes out; its answer then moves only what no newer edit has moved on since. */
export function sendEntry(home: EntryHome, patch: EntryFields): SentSave {
  let mine!: Out;
  step(home, (l) => {
    l.turns += 1;
    mine = { turn: l.turns, sentAt: l.clock, patch };
    l.out.push(mine);
    l.waiting = Object.fromEntries(Object.entries(l.waiting).filter(([key]) => !(key in patch)));
  });
  const answer = (act: (l: Ledger) => void) =>
    step(home, (l) => {
      l.out = l.out.filter((o) => o !== mine);
      act(l);
    });
  return {
    fail: () => answer(() => {}),
    land: (echo, make) =>
      answer((l) => {
        const said = entryFromEcho(echo);
        if (!l.saved) {
          l.saved = said ?? make?.() ?? null;
          if (l.saved) learn(l, FIELDS);
          for (const f of FIELDS) if (names(patch, f)) l.namedBy[f] = mine.turn;
          return;
        }
        // Another field in the answer is as old as the save, so it counts only where nothing was learnt since.
        const taken = FIELDS.filter((f) =>
          names(patch, f)
            ? (l.namedBy[f] ?? 0) < mine.turn && (said !== null || patch[f] !== undefined)
            : said !== null && (l.learnt[f] ?? 0) <= mine.sentAt,
        );
        const source = said ?? patchStub(l.saved, patch);
        l.saved = { ...l.saved, id: source.id, ...Object.fromEntries(taken.map((f) => [f, source[f]])) };
        for (const f of taken) if (names(patch, f)) l.namedBy[f] = mine.turn;
        learn(l, taken);
      }),
  };
}
