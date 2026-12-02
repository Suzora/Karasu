import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import type { SocialUser, UserPage, UserProfile as Profile } from "@/api/social";
import { renderWithProviders, signIn, signOut } from "@/test/render";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const profile = vi.fn<(key: unknown) => Promise<Profile>>();
const requests = vi.fn<() => Promise<UserPage>>();
const answer = vi.fn<(userId: number, approve: boolean) => Promise<void>>();
const lists = vi.fn<() => Promise<unknown>>();
vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  userProfile: (key: unknown) => profile(key),
  followers: () => Promise.resolve(page([])),
  followRequests: () => requests(),
  answerFollowRequest: (userId: number, approve: boolean) => answer(userId, approve),
  userList: () => lists(),
  followCounts: () => Promise.resolve({ followers: 0, following: 0, mutual: 0 }),
}));

import UserProfile from "./UserProfile";

const person = (id: number, name: string, privacy: string, isFollowing = false) =>
  ({
    id,
    name,
    siteUrl: `https://anilist.co/user/${name}`,
    avatar: null,
    isFollowing,
    isFollower: false,
    isBlocked: false,
    privacy,
    previousNames: [],
    options: null,
    mediaListOptions: { scoreFormat: "POINT_10" },
    statistics: null,
    favourites: null,
  }) as unknown as Profile;

const user = (id: number, name: string): SocialUser => ({ id, name, avatar: null, isFollowing: false, isFollower: false });

const page = (users: SocialUser[]): UserPage => ({
  pageInfo: { total: users.length, currentPage: 1, lastPage: 1, hasNextPage: false },
  users,
});

function mount(name: string, tab?: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/user/:name" element={<UserProfile />} />
    </Routes>,
    { route: tab ? `/user/${name}?tab=${tab}` : `/user/${name}` },
  );
}

afterEach(() => {
  signOut();
  vi.clearAllMocks();
});

describe("a profile that takes follow requests", () => {
  it("shows a stranger the lock and a request button, and asks for none of its tabs", async () => {
    signIn({ id: 1 });
    profile.mockResolvedValue(person(11, "Mikan", "FOLLOWER_REQUESTS"));
    mount("Mikan", "lists");
    expect(await screen.findByText("social.privateProfile")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /social.requestFollowAria/ })).toBeInTheDocument();
    expect(lists).not.toHaveBeenCalled();
  });

  it("lists its owner's open requests above the followers, and accepts one on a press", async () => {
    const me = signIn({ id: 11, name: "Mikan" });
    profile.mockResolvedValue(person(me.id, me.name, "FOLLOWER_REQUESTS"));
    requests.mockResolvedValue(page([user(22, "Hoshi")]));
    answer.mockResolvedValue(undefined);
    mount("Mikan", "followers");
    expect(await screen.findByText("social.followRequestsIncoming")).toBeInTheDocument();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /social.approveRequestAria/ }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith(22, true));
    await waitFor(() => expect(screen.queryByText("Hoshi")).not.toBeInTheDocument());
  });

  it("asks for no requests on a profile that does not take them", async () => {
    const me = signIn({ id: 11, name: "Mikan" });
    profile.mockResolvedValue(person(me.id, me.name, "PUBLIC"));
    mount("Mikan", "followers");
    expect(await screen.findByText("social.noFollowersSelf")).toBeInTheDocument();
    expect(requests).not.toHaveBeenCalled();
  });
});
