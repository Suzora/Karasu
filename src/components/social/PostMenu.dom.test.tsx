import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { checkA11y } from "@/test/a11y";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useToast } from "@/stores/toast";
import { PostMenu } from "./PostMenu";

const openUrl = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const setBlockedUser = vi.hoisted(() => vi.fn((): Promise<null> => Promise.resolve(null)));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true, setBlockedUser }));

const mikan = { id: 2, name: "Mikan", avatar: null };
const POST = "https://anilist.co/activity/7";
const BLOCK = 'social.blockPerson:{"name":"Mikan"}';
const user = () => userEvent.setup({ delay: null });
const dots = () => screen.getByRole("button", { name: "social.moreActions" });
const show = (props: Partial<Parameters<typeof PostMenu>[0]> = {}) =>
  renderWithProviders(<PostMenu who={mikan} kind="post" url={POST} excerpt="**Hello** there" {...props} />);
const choose = async (name: string) => {
  await user().click(dots());
  await user().click(await screen.findByRole("menuitem", { name }));
};

beforeEach(() => signIn());
afterEach(() => {
  signOut();
  useBlockedUsers.setState({ users: [], ids: new Set() });
  useToast.setState({ toast: null });
  vi.clearAllMocks();
});

describe("the three dots on someone else's post", () => {
  it("are not on the viewer's own", () => {
    const viewer = signIn();
    show({ who: { id: viewer.id, name: viewer.name } });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("report by opening the post on AniList, and only after saying who decides", async () => {
    show();
    await choose("social.reportPost");
    const dialog = await screen.findByRole("dialog", { name: "social.reportPost" });
    expect(dialog).toHaveTextContent("Mikan: Hello there");
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    expect(dialog).toHaveTextContent("social.reportNote");
    expect(openUrl).not.toHaveBeenCalled();
    expect(await checkA11y(dialog)).toHaveNoViolations();
    await user().click(within(dialog).getByRole("button", { name: "social.reportOnAniList" }));
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(POST);
    expect(setBlockedUser).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("report and block in one go when the box is ticked", async () => {
    show();
    await choose("social.reportPost");
    await user().click(await screen.findByRole("checkbox", { name: 'social.reportAlsoBlock:{"name":"Mikan"}' }));
    await user().click(screen.getByRole("button", { name: "social.reportOnAniList" }));
    expect(openUrl).toHaveBeenCalledOnce();
    expect(setBlockedUser).toHaveBeenCalledExactlyOnceWith(2, "Mikan", true);
  });

  it("block only after a question, and offer Undo", async () => {
    show();
    await choose(BLOCK);
    const dialog = await screen.findByRole("dialog", { name: 'social.blockTitle:{"name":"Mikan"}' });
    expect(setBlockedUser).not.toHaveBeenCalled();
    expect(await checkA11y(dialog)).toHaveNoViolations();
    await user().click(within(dialog).getByRole("button", { name: "social.block" }));
    expect(useBlockedUsers.getState().ids.has(2)).toBe(true);
    await waitFor(() => expect(useToast.getState().toast?.text).toBe("social.blockedToast"));
    useToast.getState().toast?.action?.run();
    expect(setBlockedUser).toHaveBeenLastCalledWith(2, "Mikan", false);
    expect(useBlockedUsers.getState().ids.has(2)).toBe(false);
  });

  it("say so when the block could not be saved, and claim nothing", async () => {
    setBlockedUser.mockRejectedValueOnce("disk full");
    show();
    await choose(BLOCK);
    await user().click(await screen.findByRole("button", { name: "social.block" }));
    await waitFor(() => expect(useToast.getState().toast?.kind).toBe("error"));
    expect(useBlockedUsers.getState().ids.size).toBe(0);
  });

  it("change nothing when the question is cancelled", async () => {
    show();
    await choose(BLOCK);
    await user().click(await screen.findByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setBlockedUser).not.toHaveBeenCalled();
  });

  it("open the post itself, and leave that row out on a profile", async () => {
    show();
    await choose("social.openOnAniList");
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(POST);
  });

  it("have no such row on a profile, whose header links there", async () => {
    show({ kind: "profile" });
    await user().click(dots());
    expect((await screen.findAllByRole("menuitem")).map((m) => m.textContent)).toEqual(["social.reportProfile", BLOCK]);
  });

  it("fall back to the author's profile for a post without an address", async () => {
    show({ kind: "comment", url: "" });
    await choose("social.reportComment");
    await user().click(await screen.findByRole("button", { name: "social.reportOnAniList" }));
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://anilist.co/user/Mikan");
  });
});
