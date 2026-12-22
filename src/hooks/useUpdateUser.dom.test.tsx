import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { signIn, signOut } from "@/test/render";
import { useToast } from "@/stores/toast";

const api = vi.hoisted(() => ({ update: vi.fn(), viewer: vi.fn() }));

vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  updateUser: (...args: unknown[]) => api.update(...args),
}));
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  refreshViewer: () => api.viewer(),
}));

import { useUpdateUser } from "./useUpdateUser";

beforeEach(() => {
  const viewer = signIn();
  api.update.mockReset().mockResolvedValue({ id: viewer.id });
  api.viewer.mockReset().mockResolvedValue(viewer);
});
afterEach(() => {
  signOut();
  useToast.setState({ toast: null });
});

/** Saves a new score format and answers the toast it ends in. */
async function save() {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useUpdateUser("Kyusetzu"), { wrapper });
  act(() => result.current.mutate({ scoreFormat: "POINT_100" }));
  await waitFor(() => expect(useToast.getState().toast).not.toBeNull());
  return useToast.getState().toast;
}

it("says a setting was saved", async () => {
  expect(await save()).toMatchObject({ kind: "success", text: "settings.alSaved" });
});

it("says it was not saved when AniList refused it", async () => {
  api.update.mockRejectedValue("anilist.rateLimited");
  expect(await save()).toMatchObject({ kind: "error", text: "settings.alSaveFailed" });
});

/** AniList has the setting by then, so only taking it over here is still open, and the next sync does that. */
it("never calls a saved setting failed when only the account's re-read fails", async () => {
  api.viewer.mockRejectedValue("anilist.rateLimited");
  expect(await save()).toMatchObject({
    kind: "info",
    text: "settings.alSaved",
    detail: "settings.alSavedApplyLater",
  });
});
