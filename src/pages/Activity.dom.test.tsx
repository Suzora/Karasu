import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const answer = vi.hoisted(() => ({ next: (): Promise<unknown> => Promise.resolve(null) }));

vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  singleActivity: vi.fn(() => answer.next()),
  toggleLike: vi.fn(async () => ({ id: 6001, likeCount: 5, isLiked: true })),
  activityReplies: vi.fn(async () => ({ pageInfo: { total: 0, currentPage: 1, lastPage: 1, hasNextPage: false }, replies: [] })),
}));

import Activity from "./Activity";

const mount = () =>
  renderWithProviders(
    <Routes>
      <Route path="/activity/:id" element={<Activity />} />
    </Routes>,
    { route: "/activity/5001" },
  );

afterEach(() => {
  answer.next = () => Promise.resolve(null);
});

/** A failure to ask is not an answer: only AniList saying the activity is not there may read as "gone". */
describe("Activity", () => {
  it("offers Retry when the request failed, and never calls the activity gone", async () => {
    answer.next = () => Promise.reject("anilist.rateLimited");
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("common.rateLimitedTitle");
    expect(screen.getByRole("button", { name: "common.retry" })).toBeInTheDocument();
    expect(screen.queryByText("social.activityGone")).toBeNull();
  });

  it("calls it gone when AniList answers that it is not there", async () => {
    answer.next = () => Promise.reject("Not Found.");
    mount();
    expect(await screen.findByText("social.activityGone")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  /** AniList answers an old link with the activity it was merged into, whose id is another one. */
  it("keeps a merged activity's like up to date, although the address names the old id", async () => {
    signIn();
    answer.next = () =>
      Promise.resolve({
        __typename: "TextActivity", id: 6001, text: "Merged", createdAt: 1, likeCount: 4, isLiked: false, replyCount: 0,
        siteUrl: "https://anilist.co/activity/6001", user: { id: 9, name: "Mikan", avatar: null },
      });
    mount();
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "social.like" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "social.unlike" })).toBeInTheDocument());
    signOut();
  });
});
