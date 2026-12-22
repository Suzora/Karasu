import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { SocialUser, UserPage } from "@/api/social";
import { renderWithProviders } from "@/test/render";
import { UserList } from "./UserList";

vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true }));

const person = (id: number) => ({ id, name: `User ${id}`, avatar: null, isFollowing: null, isFollower: null }) as SocialUser;
const page = (ids: number[], currentPage: number, hasNextPage: boolean): UserPage => ({
  pageInfo: { total: 3, currentPage, lastPage: 2, hasNextPage },
  users: ids.map(person),
});

describe("UserList paging", () => {
  /** Someone new on the first page moves its last person onto the second. */
  it("shows a person once when two pages both bring them", async () => {
    const fetchPage = vi.fn(async (n: number) => (n === 1 ? page([1, 2], 1, true) : page([2, 3], 2, false)));
    renderWithProviders(<UserList queryKey={["test", "people"]} fetchPage={fetchPage} emptyTitle="none" />);
    (await screen.findByRole("button", { name: /social\.loadMore/ })).click();
    expect(await screen.findByText("User 3")).toBeInTheDocument();
    expect(screen.getAllByText("User 2")).toHaveLength(1);
  });
});
