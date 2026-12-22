import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { saveTextActivity, type ActivityPage, type SavedTextActivity } from "@/api/social";
import { useActivityPost } from "./useActivityPost";

vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  saveTextActivity: vi.fn(),
}));

const ME = 6421433;
const created = { id: 50, text: "hello" } as SavedTextActivity;
const feed = (...ids: number[]): InfiniteData<ActivityPage> => ({
  pages: [{ pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false }, activities: ids.map((id) => ({ id })) }],
  pageParams: [1],
});
const ids = (data: unknown) => (data as InfiniteData<ActivityPage> | undefined)?.pages[0].activities.map((a) => (a as { id: number }).id);

let social: ReturnType<typeof useActivityPost>;
function Probe({ queryKey, load }: { queryKey?: unknown[]; load?: () => Promise<ActivityPage> }) {
  const actions = useActivityPost(ME);
  useEffect(() => {
    social = actions;
  });
  useInfiniteQuery({ queryKey: queryKey ?? ["none"], queryFn: load ?? (() => Promise.reject(new Error("unused"))), initialPageParam: 1, getNextPageParam: () => undefined, enabled: !!load });
  return null;
}

beforeEach(() => {
  signIn();
  vi.mocked(saveTextActivity).mockReset().mockResolvedValue(created);
});
afterEach(signOut);

/** The feeds are keyed the way `Social.tsx` and the profile key them. */
describe("a new status update", () => {
  it("stands first in every loaded feed that shows it, and in no other", async () => {
    const { queryClient } = renderWithProviders(<Probe />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    const shows = [["feed", ME, "following", "all"], ["feed", ME, "following", "text"], ["feed", ME, "mine", "all"], ["feed", ME, "mine", "text"], ["activities", ME]];
    const not = [["feed", ME, "following", "anime"], ["feed", ME, "mine", "manga"], ["feed", ME, "everyone", "all"], ["activities", 2]];
    for (const key of [...shows, ...not]) queryClient.setQueryData(["social", ...key], feed(1));
    await act(async () => void (await social.post.mutateAsync("hello")));
    for (const key of shows) expect(ids(queryClient.getQueryData(["social", ...key])), key.join()).toEqual([50, 1]);
    for (const key of not) expect(ids(queryClient.getQueryData(["social", ...key])), key.join()).toEqual([1]);
  });

  it("is asked for again when the feed was still loading as it was sent", async () => {
    let old!: (p: ActivityPage) => void;
    const load = vi.fn().mockReturnValueOnce(new Promise((r) => (old = r))).mockResolvedValue(feed(50, 1).pages[0]);
    const key = ["social", "feed", ME, "following", "all"];
    const { queryClient } = renderWithProviders(<Probe queryKey={key} load={load} />);
    await act(async () => void (await social.post.mutateAsync("hello")));
    await act(async () => old(feed(1).pages[0]));
    await waitFor(() => expect(ids(queryClient.getQueryData(key))).toEqual([50, 1]));
  });
});
