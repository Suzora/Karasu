import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { useToast } from "@/stores/toast";
import { OwnActions, PostEditor } from "./OwnPost";

const press = (name: string | RegExp) => userEvent.setup({ delay: null }).click(screen.getByRole("button", { name }));
const toast = () => useToast.getState().toast;

/** The pencil and the bin on a post the viewer wrote. */
describe("the actions on an own post", () => {
  it("asks before deleting, and a refusal of the question deletes nothing", async () => {
    const onDelete = vi.fn();
    renderWithProviders(<OwnActions kind="comment" excerpt="**Hello** there" onEdit={vi.fn()} onDelete={onDelete} />);
    await press("social.deletePost");
    const dialog = screen.getByRole("alertdialog", { name: "social.deleteCommentTitle" });
    expect(dialog).toHaveTextContent("Hello there");
    expect(dialog).toHaveTextContent("social.deleteNote");
    await press("common.cancel");
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("deletes once confirmed", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<OwnActions kind="thread" excerpt="Title" onDelete={onDelete} />);
    expect(screen.queryByRole("button", { name: "social.editPost" })).toBeNull();
    await press("social.deletePost");
    const all = screen.getAllByRole("button", { name: "social.deletePost" });
    await userEvent.setup({ delay: null }).click(all[all.length - 1]);
    expect(onDelete).toHaveBeenCalledOnce();
    await waitFor(() => expect(toast()).toMatchObject({ kind: "success", text: "social.postDeleted" }));
  });

  it("says so when AniList refuses", async () => {
    renderWithProviders(<OwnActions kind="reply" excerpt="x" onDelete={() => Promise.reject(new Error("no"))} />);
    await press("social.deletePost");
    const all = screen.getAllByRole("button", { name: "social.deletePost" });
    await userEvent.setup({ delay: null }).click(all[all.length - 1]);
    await waitFor(() => expect(toast()).toMatchObject({ kind: "error", text: "social.deleteFailed" }));
  });
});

describe("editing in place", () => {
  beforeEach(() => void signIn());
  afterEach(signOut);

  it("starts from the post's own text, with AniList's emoji codes read back, and saves the trimmed text", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderWithProviders(<PostEditor text="Nice &#128514;" onSave={onSave} onClose={onClose} />);
    const field = screen.getByRole("textbox", { name: "social.editPost" });
    expect(field).toHaveValue("Nice 😂");
    // Nothing changed yet, so there is nothing to save.
    expect(screen.getByRole("button", { name: "common.save" })).toBeDisabled();
    await userEvent.setup({ delay: null }).type(field, " indeed ");
    await press("common.save");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Nice 😂 indeed");
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("keeps the words on screen when saving fails", async () => {
    const onClose = vi.fn();
    renderWithProviders(<PostEditor text="Old" onSave={() => Promise.reject(new Error("no"))} onClose={onClose} />);
    await userEvent.setup({ delay: null }).type(screen.getByRole("textbox"), " new");
    await press("common.save");
    await waitFor(() => expect(toast()).toMatchObject({ kind: "error", text: "social.editFailed" }));
    expect(screen.getByRole("textbox")).toHaveValue("Old new");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves without saving", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(<PostEditor text="Old" onSave={onSave} onClose={onClose} />);
    await press("common.cancel");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });
});
