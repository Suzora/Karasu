import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const mutate = vi.fn();
vi.mock("@/hooks/useActivityPost", () => ({
  useActivityPost: () => ({ post: { mutate, isPending: false } }),
}));

import { ActivityComposer } from "./ActivityComposer";

afterEach(signOut);

async function typeAndPost() {
  const user = userEvent.setup({ delay: null });
  await user.type(screen.getByRole("textbox"), "hello");
  await user.click(screen.getByRole("button", { name: /social\.post/ }));
  return user;
}

describe("posting a status update from a private account", () => {
  it("asks first, and posts once the dialog's own button is pressed", async () => {
    signIn({ privacy: "PRIVATE" });
    renderWithProviders(<ActivityComposer />);
    const user = await typeAndPost();
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByText("social.privatePostNote")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /social\.post/ });
    await user.click(buttons[buttons.length - 1]);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toBe("hello");
  });

  it("posts straight away from an account others can see", async () => {
    signIn({ privacy: "FOLLOWER_REQUESTS" });
    renderWithProviders(<ActivityComposer />);
    await typeAndPost();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("social.privatePostNote")).not.toBeInTheDocument();
  });
});
