import { afterEach, describe, expect, it, vi } from "vitest";
import { useBlockedUsers } from "@/stores/blockedUsers";

const api = vi.hoisted(() => ({
  listBlockedUsers: vi.fn(() => Promise.resolve([{ id: 7, name: "Mikan" }])),
  setBlockedUser: vi.fn((): Promise<null> => Promise.resolve(null)),
}));
vi.mock("@/api/anilist", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/anilist")>()),
  ...api,
  isTauri: true,
}));

afterEach(() => {
  useBlockedUsers.setState({ users: [], ids: new Set() });
  vi.clearAllMocks();
});

describe("blocked users store", () => {
  it("reads the list the device keeps", async () => {
    await useBlockedUsers.getState().init();
    expect(useBlockedUsers.getState().users).toEqual([{ id: 7, name: "Mikan" }]);
    expect(useBlockedUsers.getState().ids.has(7)).toBe(true);
  });

  it("hides at once and keeps it once the write lands", async () => {
    const pending = useBlockedUsers.getState().setBlocked(8, "Hoshi", true);
    expect(useBlockedUsers.getState().ids.has(8)).toBe(true);
    await pending;
    expect(api.setBlockedUser).toHaveBeenCalledWith(8, "Hoshi", true);
  });

  it("puts back only its own person when the write fails, and says so", async () => {
    useBlockedUsers.setState({ users: [{ id: 7, name: "Mikan" }], ids: new Set([7]) });
    api.setBlockedUser.mockRejectedValueOnce("disk full");
    await expect(useBlockedUsers.getState().setBlocked(8, "Hoshi", true)).rejects.toBe("disk full");
    expect(useBlockedUsers.getState().users).toEqual([{ id: 7, name: "Mikan" }]);

    api.setBlockedUser.mockRejectedValueOnce("disk full");
    await expect(useBlockedUsers.getState().setBlocked(7, "Mikan", false)).rejects.toBe("disk full");
    expect(useBlockedUsers.getState().ids.has(7)).toBe(true);
  });
});
