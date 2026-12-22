import { afterEach, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { renderWithProviders, signIn, signOut } from "@/test/render";

type Handler = (event: { payload: { mediaId: number; episode: number } }) => void;
const heard = vi.hoisted(() => new Map<string, Handler>());
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, handler: Handler) => {
    heard.set(name, handler);
    return Promise.resolve(() => heard.delete(name));
  }),
}));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true }));

import DetectionPopup from "./DetectionPopup";

afterEach(() => signOut());

/** The title's page keeps its own copy of the entry, so a landed scrobble marks that one copy, and no other, as old. */
it("marks the scrobbled title's page as out of date, and only that one", async () => {
  signIn();
  const { queryClient } = renderWithProviders(<DetectionPopup />);
  queryClient.setQueryDefaults(["mediaDetail"], { gcTime: Infinity });
  queryClient.setQueryData(["mediaDetail", 1], { id: 1 });
  queryClient.setQueryData(["mediaDetail", 2], { id: 2 });
  act(() => heard.get("scrobble-done")!({ payload: { mediaId: 1, episode: 6 } }));
  await waitFor(() => expect(queryClient.getQueryState(["mediaDetail", 1])?.isInvalidated).toBe(true));
  expect(queryClient.getQueryState(["mediaDetail", 2])?.isInvalidated).toBe(false);
});
