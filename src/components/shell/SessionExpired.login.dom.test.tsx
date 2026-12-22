import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useAuth } from "@/stores/auth";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const mocks = vi.hoisted(() => ({ startLogin: vi.fn(), openUrl: vi.fn() }));

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  startLogin: () => mocks.startLogin(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => mocks.openUrl(url) }));

import SessionExpired from "./SessionExpired";

beforeEach(() => {
  mocks.startLogin.mockReset().mockResolvedValue("https://anilist.co/login");
  mocks.openUrl.mockReset().mockResolvedValue(undefined);
  signIn();
  useAuth.setState({ sessionExpired: true });
});
afterEach(signOut);

/** Nothing tells Karasu that a browser tab was closed, so the way back in has to stay open while it waits. */
describe("SessionExpired sign-in", () => {
  it("can be pressed again after the browser tab was closed", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<SessionExpired />);
    await user.click(screen.getByRole("button"));
    expect(await screen.findByText("auth.expiredWaiting")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "auth.expiredAction" }));
    await waitFor(() => expect(mocks.openUrl).toHaveBeenCalledTimes(2));
  });

  it("says why the sign-in could not start", async () => {
    const user = userEvent.setup({ delay: null });
    mocks.startLogin.mockRejectedValue("Could not open the login callback port");
    renderWithProviders(<SessionExpired />);
    await user.click(screen.getByRole("button"));
    expect(await screen.findByText("Could not open the login callback port")).toBeInTheDocument();
  });
});
