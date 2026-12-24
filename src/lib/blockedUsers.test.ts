import { describe, expect, it } from "vitest";
import { isBlockedUser, unreadWithoutBlocked, withoutBlocked } from "./blockedUsers";

const blocked = new Set([7]);

describe("blocked people", () => {
  it("takes out their rows and keeps one without a person", () => {
    const rows = [{ id: 1, by: 7 }, { id: 2, by: 8 }, { id: 3, by: null }, { id: 4, by: undefined }];
    expect(withoutBlocked(rows, blocked, (r) => r.by).map((r) => r.id)).toEqual([2, 3, 4]);
  });

  it("never reads a missing id as blocked", () => {
    expect(isBlockedUser(undefined, new Set([0]))).toBe(false);
    expect(isBlockedUser(7, blocked)).toBe(true);
  });

  it("takes only their unread rows off the count", () => {
    expect(unreadWithoutBlocked(2, [7, 8, 7], blocked)).toBe(1);
    expect(unreadWithoutBlocked(0, [7, 7], blocked)).toBe(0);
    expect(unreadWithoutBlocked(30, [7, null, 8], blocked)).toBe(29);
  });
});
