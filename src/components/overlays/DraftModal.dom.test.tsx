import { useState, type ReactElement } from "react";
import { useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { saveReview, updateUser } from "@/api/social";
import { afterBackSettles } from "@/hooks/useBackClose";
import { NewThreadModal } from "./NewThreadModal";
import { ProfileEditModal } from "./ProfileEditModal";
import { ReviewComposerModal } from "./ReviewComposerModal";

vi.mock("@/api/social", async (orig) => ({ ...(await orig<typeof import("@/api/social")>()), saveReview: vi.fn(), updateUser: vi.fn() }));

const onClose = vi.fn();
const user = userEvent.setup({ delay: null });
const existing = { id: 2, summary: "A summary that is long enough", body: "Body ".repeat(500), score: 80, private: false };

type Case = [string, () => ReactElement, () => HTMLElement];
const CASES: Case[] = [
  ["a new review", () => <ReviewComposerModal mediaId={5} onClose={onClose} />, () => screen.getByLabelText("review.bodyLabel")],
  ["an edited review", () => <ReviewComposerModal mediaId={5} existing={existing} onClose={onClose} />, () => screen.getByLabelText("review.summaryLabel")],
  ["a new thread", () => <NewThreadModal onClose={onClose} />, () => screen.getByLabelText("forum.bodyLabel")],
  ["a profile's text", () => <ProfileEditModal viewerName="Kyusetzu" about="Hi" profileColor={null} onClose={onClose} />, () => screen.getByLabelText("social.bio")],
];
const WAYS: [string, () => Promise<unknown>][] = [
  ["Escape", () => user.keyboard("{Escape}")],
  ["a click beside it", () => user.click(document.querySelector("[data-overlay]")!)],
  ["the X", () => user.click(screen.getByRole("button", { name: "window.close" }))],
  ["Cancel", () => user.click(screen.getByRole("button", { name: "common.cancel" }))],
  [
    "Back",
    () =>
      act(async () => {
        const left = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
        window.history.back();
        await left;
      }),
  ],
];
const question = () => screen.findByRole("alertdialog", { name: "confirm.discardDraft" });

/** A dialog that holds written text asks before it lets go of it, whichever way it is left. */
describe("leaving a dialog with written text", () => {
  beforeEach(async () => {
    signIn();
    onClose.mockReset();
    await act(() => new Promise<void>((resolve) => afterBackSettles(resolve)));
  });
  afterEach(signOut);

  describe.each(CASES)("%s", (_name, dialog, field) => {
    it.each(WAYS)("asks on %s, and keeps the text until it is told to discard it", async (_way, leave) => {
      renderWithProviders(dialog());
      await user.type(field(), "word");
      await leave();
      const asked = await question();
      expect(onClose).not.toHaveBeenCalled();
      expect(within(asked).getByRole("button", { name: "common.cancel" })).toHaveFocus();

      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(onClose).not.toHaveBeenCalled();
      expect((field() as HTMLTextAreaElement).value).toMatch(/word$/);

      await user.keyboard("{Escape}");
      await user.click(within(await question()).getByRole("button", { name: "confirm.discard" }));
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("closes at once while nothing was written", async () => {
      renderWithProviders(dialog());
      await user.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledOnce();
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
  });

  it("stays while the text is on its way, and closes without a question once it is saved", async () => {
    let saved!: (id: number) => void;
    vi.mocked(saveReview).mockReturnValue(new Promise((resolve) => (saved = resolve)));
    renderWithProviders(<ReviewComposerModal mediaId={5} existing={existing} onClose={onClose} />);
    await user.type(screen.getByLabelText("review.summaryLabel"), "!");
    await user.click(screen.getByRole("button", { name: "review.publish" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "common.cancel" })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => saved(2));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  describe("by the bio editor's link to the other account settings", () => {
    /** The editor as a profile holds it: closing takes it away, and the page behind says where the app stands. */
    function Profile() {
      const [open, setOpen] = useState(true);
      const { pathname, search } = useLocation();
      return (
        <>
          <output>{pathname + search}</output>
          {open && <ProfileEditModal viewerName="Kyusetzu" about="Hi" profileColor={null} onClose={() => setOpen(false)} />}
        </>
      );
    }
    const place = () => screen.getByRole("status", { hidden: true }).textContent;
    const link = () => screen.getByRole("link", { name: "social.otherAccountSettings" });

    it("asks first, and goes there only once the text may be discarded", async () => {
      renderWithProviders(<Profile />, { route: "/user/Kyusetzu" });
      await user.type(screen.getByLabelText("social.bio"), "word");
      await user.click(link());
      await question();
      expect(place()).toBe("/user/Kyusetzu");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(place()).toBe("/user/Kyusetzu");
      expect(screen.getByLabelText("social.bio")).toHaveValue("Hiword");

      await user.click(link());
      await user.click(within(await question()).getByRole("button", { name: "confirm.discard" }));
      await waitFor(() => expect(place()).toBe("/settings?pane=account"));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("stays on the page after Cancel, when the question asked later is about closing", async () => {
      renderWithProviders(<Profile />, { route: "/user/Kyusetzu" });
      await user.type(screen.getByLabelText("social.bio"), "word");
      await user.click(link());
      await user.click(within(await question()).getByRole("button", { name: "common.cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      await user.keyboard("{Escape}");
      await user.click(within(await question()).getByRole("button", { name: "confirm.discard" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await act(() => new Promise<void>((resolve) => afterBackSettles(resolve)));
      expect(place()).toBe("/user/Kyusetzu");
    });

    it("goes there at once while nothing was written", async () => {
      renderWithProviders(<Profile />, { route: "/user/Kyusetzu" });
      await user.click(link());
      expect(place()).toBe("/settings?pane=account");
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("does nothing while the text is on its way", async () => {
      vi.mocked(updateUser).mockReturnValue(new Promise(() => {}));
      renderWithProviders(<Profile />, { route: "/user/Kyusetzu" });
      await user.type(screen.getByLabelText("social.bio"), "word");
      await user.click(screen.getByRole("button", { name: "common.save" }));
      expect(link()).toHaveAttribute("aria-disabled", "true");
      await user.click(link());
      expect(place()).toBe("/user/Kyusetzu");
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
  });
});
