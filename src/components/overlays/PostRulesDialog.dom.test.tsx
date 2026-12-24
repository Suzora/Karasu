import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { agreePostRules, getPostRules } from "@/api/anilist";
import { saveReview, saveTextActivity, saveThread, updateUser } from "@/api/social";
import { ActivityComposer } from "@/components/social/ActivityComposer";
import { PostEditor } from "@/components/social/OwnPost";
import { GUIDELINES_URL, POST_RULES_VERSION } from "@/lib/postRules";
import { agreeFirst, usePostRules } from "@/stores/postRules";
import { backSettled } from "@/test/backSettled";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { NewThreadModal } from "./NewThreadModal";
import { PostRulesHost } from "./PostRulesDialog";
import { ProfileEditModal } from "./ProfileEditModal";
import { ReviewComposerModal } from "./ReviewComposerModal";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true, agreePostRules: vi.fn(), getPostRules: vi.fn() }));
vi.mock("@/api/social", async (orig) => ({ ...(await orig<typeof import("@/api/social")>()), saveTextActivity: vi.fn(), saveThread: vi.fn(), saveReview: vi.fn(), updateUser: vi.fn() }));

const ME = 6421433;
const row = (userId = ME, version = POST_RULES_VERSION) => ({ userId, version, agreedAt: 100 });
const user = userEvent.setup({ delay: null });
const question = () => screen.findByRole("alertdialog", { name: "postRules.title" });
const gone = () => waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
const press = async (name: string) => user.click(within(await question()).getByRole("button", { name }));
/** Signed in, and never asked before. */
const newcomer = (viewer = {}) => {
  signIn(viewer);
  usePostRules.setState({ agreed: null });
};
const composer = () =>
  renderWithProviders(
    <>
      <PostRulesHost />
      <ActivityComposer />
    </>,
  );
const field = () => screen.getByRole("textbox");
const post = async (text: string) => {
  await user.type(field(), text);
  await user.click(screen.getByRole("button", { name: "social.post" }));
};

beforeEach(async () => {
  vi.mocked(agreePostRules).mockReset().mockResolvedValue(row());
  vi.mocked(saveTextActivity).mockReset().mockResolvedValue({ id: 1 } as never);
  vi.mocked(updateUser).mockReset().mockResolvedValue({ id: ME } as never);
  await backSettled();
});
afterEach(signOut);

describe("the first text from this device", () => {
  it("asks before anything is sent, with Cancel under the finger", async () => {
    newcomer();
    composer();
    await post("hello");
    expect(within(await question()).getByRole("button", { name: "common.cancel" })).toHaveFocus();
    expect(saveTextActivity).not.toHaveBeenCalled();
    expect(agreePostRules).not.toHaveBeenCalled();
  });

  it("keeps the words and sends nothing on Cancel, and asks again the next time", async () => {
    newcomer();
    composer();
    await post("hello");
    await press("common.cancel");
    await gone();
    expect(field()).toHaveValue("hello");
    expect(agreePostRules).not.toHaveBeenCalled();
    expect(saveTextActivity).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "social.post" }));
    await question();
  });

  it("goes out once after the agreement is stored, and the second one goes straight out", async () => {
    newcomer();
    composer();
    await post("hello");
    await press("postRules.agreePost");
    await waitFor(() => expect(saveTextActivity).toHaveBeenCalledOnce());
    expect(agreePostRules).toHaveBeenCalledExactlyOnceWith(POST_RULES_VERSION);
    expect(vi.mocked(agreePostRules).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(saveTextActivity).mock.invocationCallOrder[0]);
    await gone();
    await waitFor(() => expect(field()).toHaveValue(""));
    await post("again");
    await waitFor(() => expect(saveTextActivity).toHaveBeenCalledTimes(2));
    expect(agreePostRules).toHaveBeenCalledOnce();
  });

  it("stays unsent while the agreement cannot be stored, and says so", async () => {
    vi.mocked(agreePostRules).mockRejectedValueOnce("Save failed");
    newcomer();
    composer();
    await post("hello");
    await press("postRules.agreePost");
    expect(await screen.findByText("postRules.saveFailed")).toBeInTheDocument();
    expect(saveTextActivity).not.toHaveBeenCalled();
    await press("postRules.agreePost");
    await waitFor(() => expect(saveTextActivity).toHaveBeenCalledOnce());
  });

  it("brings the question about a private profile after the rules", async () => {
    newcomer({ privacy: "PRIVATE" });
    composer();
    await post("hello");
    await press("postRules.agree");
    expect(await screen.findByText("social.privatePostNote")).toBeInTheDocument();
    expect(saveTextActivity).not.toHaveBeenCalled();
  });
});

describe("a text in a dialog of its own", () => {
  const existing = { id: 2, summary: "A summary that is long enough", body: "Body ".repeat(500), score: 80, private: false };

  it("stays in it on Cancel, and goes out from it once agreed: a thread", async () => {
    vi.mocked(saveThread).mockReset().mockResolvedValue({ id: 99 });
    const onClose = vi.fn();
    newcomer();
    renderWithProviders(
      <>
        <PostRulesHost />
        <NewThreadModal onClose={onClose} />
      </>,
    );
    await user.type(screen.getByLabelText("forum.threadTitleLabel"), "Hello");
    await user.type(screen.getByLabelText("forum.bodyLabel"), "Text");
    await user.click(screen.getByRole("button", { name: "Anime" }));
    await user.click(screen.getByRole("button", { name: "forum.create" }));
    await question();
    await user.keyboard("{Escape}");
    await gone();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("forum.bodyLabel")).toHaveValue("Text");
    expect(saveThread).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "forum.create" }));
    await press("postRules.agreePost");
    await waitFor(() => expect(saveThread).toHaveBeenCalledOnce());
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("gives way to Back alone, with the dialog beneath still holding the text", async () => {
    const onClose = vi.fn();
    newcomer();
    renderWithProviders(
      <>
        <PostRulesHost />
        <NewThreadModal onClose={onClose} />
      </>,
    );
    await user.type(screen.getByLabelText("forum.threadTitleLabel"), "Hello");
    await user.type(screen.getByLabelText("forum.bodyLabel"), "Text");
    await user.click(screen.getByRole("button", { name: "Anime" }));
    await user.click(screen.getByRole("button", { name: "forum.create" }));
    await question();
    await act(async () => {
      const left = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      window.history.back();
      await left;
    });
    await gone();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("forum.bodyLabel")).toHaveValue("Text");
  });

  it("waits for the answer: a review", async () => {
    vi.mocked(saveReview).mockReset().mockResolvedValue(2);
    newcomer();
    renderWithProviders(
      <>
        <PostRulesHost />
        <ReviewComposerModal mediaId={5} existing={existing} onClose={() => {}} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "review.publish" }));
    await question();
    expect(saveReview).not.toHaveBeenCalled();
    await press("postRules.agreePost");
    await waitFor(() => expect(saveReview).toHaveBeenCalledOnce());
  });
});

describe("an edited text", () => {
  it("asks too, and its button says save", async () => {
    const onSave = vi.fn(() => Promise.resolve());
    newcomer();
    renderWithProviders(
      <>
        <PostRulesHost />
        <PostEditor text="Old" onSave={onSave} onClose={() => {}} />
      </>,
    );
    await user.type(field(), " and new");
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await press("postRules.agreeSave");
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith("Old and new"));
  });

  it("is a new bio, and not a new profile colour", async () => {
    newcomer();
    renderWithProviders(
      <>
        <PostRulesHost />
        <ProfileEditModal viewerName="Kyusetzu" about="Hi" profileColor={null} onClose={() => {}} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "social.profileColor_red" }));
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateUser).toHaveBeenCalledExactlyOnceWith({ profileColor: "red" }));
    await user.type(screen.getByLabelText("social.bio"), " there");
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await question();
    expect(updateUser).toHaveBeenCalledOnce();
  });
});

describe("who agreed", () => {
  it.each([
    ["another account", row(8)],
    ["an older wording", row(ME, POST_RULES_VERSION - 1)],
    ["nobody", null],
  ])("is asked again after %s", async (_who, stored) => {
    vi.mocked(getPostRules).mockResolvedValue(stored);
    newcomer();
    await usePostRules.getState().init();
    const send = vi.fn();
    agreeFirst(send);
    expect(send).not.toHaveBeenCalled();
    expect(usePostRules.getState().asking).not.toBeNull();
  });

  it("is not asked again once this account's agreement has been read", async () => {
    vi.mocked(getPostRules).mockResolvedValue(row());
    newcomer();
    await usePostRules.getState().init();
    const send = vi.fn();
    agreeFirst(send);
    expect(send).toHaveBeenCalledOnce();
  });

  it("is asked when the stored agreement cannot be read", async () => {
    vi.mocked(getPostRules).mockRejectedValue("locked");
    newcomer();
    await usePostRules.getState().init();
    agreeFirst(vi.fn());
    expect(usePostRules.getState().asking).not.toBeNull();
  });

  it("never sends what one account wrote under another that signed in meanwhile", async () => {
    vi.mocked(agreePostRules).mockResolvedValue(row(8));
    newcomer();
    const send = vi.fn();
    agreeFirst(send);
    await usePostRules.getState().agree();
    expect(send).not.toHaveBeenCalled();
    expect(usePostRules.getState().asking).toBeNull();
  });
});

it("opens AniList's own rules outside the app", async () => {
  newcomer();
  composer();
  await post("hello");
  await press("postRules.guidelinesLink");
  expect(openUrl).toHaveBeenCalledWith(GUIDELINES_URL);
});
