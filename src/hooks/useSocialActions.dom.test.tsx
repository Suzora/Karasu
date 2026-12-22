import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { saveActivityReply, toggleFollow, toggleLike, type ActivityReply } from "@/api/social";
import { useFollow } from "./useFollow";
import { useSocialActions } from "./useSocialActions";

vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  saveActivityReply: vi.fn(),
  toggleFollow: vi.fn(),
  toggleLike: vi.fn(),
}));

/** An answer the test gives when it is ready, so a press can land while a query is still loading. */
function later<T>() {
  let give!: (value: T) => void;
  let fail!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  return { promise, give, fail };
}

const reply = (id: number): ActivityReply => ({ id, text: `reply ${id}`, createdAt: 1, likeCount: 0, isLiked: false, user: null });
const ids = (rows: unknown) => (rows as ActivityReply[] | undefined)?.map((r) => r.id);

let social: ReturnType<typeof useSocialActions>;
let follow: ReturnType<typeof useFollow>;
/** One query under the social key, drawn the way the pages draw theirs. */
function Probe({ queryKey, load }: { queryKey: unknown[]; load: () => Promise<unknown> }) {
  const actions = useSocialActions();
  const press = useFollow();
  useEffect(() => {
    social = actions;
    follow = press;
  });
  const q = useQuery({ queryKey, queryFn: load });
  return <p>{q.isLoading ? "loading" : q.error ? "failed" : q.data == null ? "empty" : "loaded"}</p>;
}

beforeEach(() => {
  signIn();
  vi.mocked(toggleLike).mockReset().mockResolvedValue({ id: 7, likeCount: 1, isLiked: true });
  vi.mocked(toggleFollow).mockReset().mockResolvedValue({ id: 9, name: "Mikan", isFollowing: true, isFollower: false });
  vi.mocked(saveActivityReply).mockReset().mockResolvedValue(reply(3));
});
afterEach(signOut);

describe("a press while something else loads", () => {
  it.each([
    ["an activity's like", ["social", "activityReplies", 7], () => social.like.mutateAsync({ id: 7, type: "ACTIVITY" })],
    ["a thread's like", ["social", "threadComments", 7], () => social.like.mutateAsync({ id: 7, type: "THREAD" })],
    ["a like on the thing still loading", ["social", "activity", 7], () => social.like.mutateAsync({ id: 7, type: "ACTIVITY" })],
    ["a follow", ["social", "reviewFeed", 9], () => follow.mutateAsync({ userId: 9, name: "Mikan" })],
    ["a follow while a list of people loads", ["social", "followers", 9], () => follow.mutateAsync({ userId: 9, name: "Mikan" })],
  ])("%s lets the query finish", async (_name, queryKey, press) => {
    const answer = later<unknown>();
    renderWithProviders(<Probe queryKey={queryKey} load={() => answer.promise} />);
    await act(async () => void (await press()));
    expect(screen.getByText("loading")).toBeInTheDocument();
    await act(async () => answer.give({ id: 1, pages: [], pageParams: [] }));
    expect(await screen.findByText("loaded")).toBeInTheDocument();
  });

  it("a like still stops an older answer from overwriting what it changes", async () => {
    const stale = later<unknown>();
    const { queryClient } = renderWithProviders(<Probe queryKey={["social", "activity", 7]} load={() => stale.promise} />);
    act(() => void queryClient.setQueryData(["social", "activity", 7], { id: 7, likeCount: 0, isLiked: false }));
    act(() => void queryClient.invalidateQueries({ queryKey: ["social", "activity", 7] }));
    await act(async () => void (await social.like.mutateAsync({ id: 7, type: "ACTIVITY" })));
    await act(async () => stale.give({ id: 7, likeCount: 0, isLiked: false }));
    expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ likeCount: 1, isLiked: true });
  });

  it("a refused like leaves a copy that arrived meanwhile as AniList gave it", async () => {
    const refused = later<never>();
    const answer = later<unknown>();
    vi.mocked(toggleLike).mockReturnValue(refused.promise);
    const { queryClient } = renderWithProviders(<Probe queryKey={["social", "activity", 7]} load={() => answer.promise} />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    queryClient.setQueryData(["social", "feed", 1], { pages: [{ pageInfo: {}, activities: [{ id: 7, likeCount: 0, isLiked: false }] }], pageParams: [1] });
    act(() => social.like.mutate({ id: 7, type: "ACTIVITY" }));
    await waitFor(() => expect(toggleLike).toHaveBeenCalled());
    await act(async () => answer.give({ id: 7, likeCount: 0, isLiked: false }));
    await act(async () => refused.fail(new Error("no")));
    expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ likeCount: 0, isLiked: false });
    expect(queryClient.getQueryData(["social", "feed", 1])).toMatchObject({ pages: [{ activities: [{ likeCount: 0, isLiked: false }] }] });
  });
});

describe("two presses before the first answer", () => {
  const start = { id: 7, likeCount: 3, isLiked: false };
  const landed = { id: 7, likeCount: 4, isLiked: true };
  /** Presses twice, each press seen in the cache before the next, and hands back both answers. */
  const pressTwice = async (type: "ACTIVITY" | "THREAD") => {
    const answers = [later<typeof landed>(), later<typeof landed>()];
    vi.mocked(toggleLike).mockReturnValueOnce(answers[0].promise).mockReturnValueOnce(answers[1].promise);
    const key = ["social", type.toLowerCase(), 7];
    const { queryClient } = renderWithProviders(<Probe queryKey={["none"]} load={() => Promise.resolve(1)} />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    queryClient.setQueryData(key, start);
    const cached = () => queryClient.getQueryData(key);
    act(() => social.like.mutate({ id: 7, type }));
    await waitFor(() => expect(cached()).toMatchObject({ likeCount: 4, isLiked: true }));
    return { answers, cached, queryClient, key, again: async () => {
      act(() => social.like.mutate({ id: 7, type }));
      await waitFor(() => expect(cached()).toMatchObject({ likeCount: 3, isLiked: false }));
      await waitFor(() => expect(toggleLike).toHaveBeenCalledTimes(2));
    } };
  };
  const refuse = (a: { fail: (r: unknown) => void }) => act(async () => a.fail(new Error("no")));

  it.each([
    ["ACTIVITY", [0, 1]],
    ["ACTIVITY", [1, 0]],
    ["THREAD", [0, 1]],
    ["THREAD", [1, 0]],
  ] as const)("both refused leave %s as it was, answered in the order %j", async (type, order) => {
    const { answers, cached, again } = await pressTwice(type);
    await again();
    for (const i of order) await refuse(answers[i]);
    expect(cached()).toMatchObject({ likeCount: 3, isLiked: false });
  });

  it("only the second refused keeps what AniList said to the first", async () => {
    const { answers, cached, again } = await pressTwice("THREAD");
    await again();
    await act(async () => answers[0].give(landed));
    await refuse(answers[1]);
    expect(cached()).toMatchObject({ likeCount: 4, isLiked: true });
  });

  it("a copy read between them takes back the second press alone", async () => {
    const { answers, cached, again, queryClient, key } = await pressTwice("THREAD");
    act(() => void queryClient.setQueryData(key, { id: 7, likeCount: 4, isLiked: true }));
    await again();
    await refuse(answers[0]);
    expect(cached()).toMatchObject({ likeCount: 3, isLiked: false });
    await refuse(answers[1]);
    expect(cached()).toMatchObject({ likeCount: 4, isLiked: true });
  });
});

describe("a reply sent before the replies are there", () => {
  const key = ["social", "activityReplies", 7];

  it("reads them again when they had failed, instead of standing alone", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue([reply(1), reply(2), reply(3)]);
    const { queryClient } = renderWithProviders(<Probe queryKey={key} load={load} />);
    await screen.findByText("failed");
    await act(async () => void (await social.reply.mutateAsync({ activityId: 7, text: "hi" })));
    await waitFor(() => expect(ids(queryClient.getQueryData(key))).toEqual([1, 2, 3]));
  });

  it("asks anew while they load, since that answer may predate the reply", async () => {
    const old = later<ActivityReply[]>();
    const load = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue([reply(1), reply(3)]);
    const { queryClient } = renderWithProviders(<Probe queryKey={key} load={load} />);
    await act(async () => void (await social.reply.mutateAsync({ activityId: 7, text: "hi" })));
    await act(async () => old.give([reply(1)]));
    await waitFor(() => expect(ids(queryClient.getQueryData(key))).toEqual([1, 3]));
  });

  it("joins the ones already on screen without a request", async () => {
    const load = vi.fn().mockResolvedValue([reply(1)]);
    const { queryClient } = renderWithProviders(<Probe queryKey={key} load={load} />);
    await screen.findByText("loaded");
    await act(async () => void (await social.reply.mutateAsync({ activityId: 7, text: "hi" })));
    expect(ids(queryClient.getQueryData(key))).toEqual([1, 3]);
    expect(load).toHaveBeenCalledOnce();
  });
});
