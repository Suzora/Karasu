import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/api/anilist", () => ({ gql: sent.gql }));

import { saveTextActivity, updateUser } from "@/api/social";
import { setMayPost } from "./shared";

/** The last guard before AniList; a `.dom.` file because it sets module state the node project would share. */
describe("a text for AniList", () => {
  beforeEach(() => {
    sent.gql.mockReset().mockResolvedValue({ SaveTextActivity: { id: 1 }, UpdateUser: { id: 1 } });
    setMayPost(() => false);
  });

  it("is not sent before the rules are agreed to, and is sent after", async () => {
    await expect(saveTextActivity("hello")).rejects.toThrow("POST_RULES");
    expect(sent.gql).not.toHaveBeenCalled();
    setMayPost(() => true);
    await saveTextActivity("hello");
    expect(sent.gql).toHaveBeenCalledOnce();
  });

  it("is the bio or the badge of an account update, and none of its choices", async () => {
    await expect(updateUser({ about: "Hi" })).rejects.toThrow("POST_RULES");
    await expect(updateUser({ donatorBadge: "Crow" })).rejects.toThrow("POST_RULES");
    expect(sent.gql).not.toHaveBeenCalled();
    await updateUser({ scoreFormat: "POINT_100" });
    await updateUser({ about: "" });
    expect(sent.gql).toHaveBeenCalledTimes(2);
  });
});
