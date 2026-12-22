import { describe, expect, it } from "vitest";
import type { ListEntryStub } from "@/api/queries";
import { patchStub, restoreStub } from "./detailEntry";

const stub: ListEntryStub = { id: 7, status: "CURRENT", progress: 5, score: 8, repeat: 0, notes: null };

describe("patchStub", () => {
  it("takes the fields a save names, a zero and an emptied note included, and leaves the rest", () => {
    expect(patchStub(stub, { score: 0, notes: "" })).toEqual({ ...stub, score: 0, notes: "" });
    expect(patchStub(stub, { progress: 6 })).toEqual({ ...stub, progress: 6 });
  });

  it("ignores fields the page does not show", () => {
    expect(patchStub(stub, { private: true })).toEqual(stub);
  });
});

describe("restoreStub", () => {
  it("puts a failed save's fields back", () => {
    expect(restoreStub({ ...stub, progress: 6 }, { progress: 6 }, stub)).toEqual(stub);
  });

  /** A tap made while the failing save was out is newer than it, so the rollback leaves it alone. */
  it("keeps a field that has moved on since", () => {
    expect(restoreStub({ ...stub, progress: 7, score: 9 }, { progress: 6, score: 9 }, stub)).toEqual({ ...stub, progress: 7 });
  });
});
