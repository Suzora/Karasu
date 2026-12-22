import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Viewer } from "@/api/types";
import { useAuth } from "@/stores/auth";
import { signIn, signOut } from "@/test/render";

const api = vi.hoisted(() => ({ viewer: vi.fn() }));

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  refreshViewer: () => api.viewer(),
}));

import { useCompleteViewer } from "./useCompleteViewer";

const options = { airingNotifications: true, notificationOptions: [] };
/** What a build from before the two newest fields left in the cache. */
const old: Partial<Viewer> = { mediaListOptions: { scoreFormat: "POINT_10" }, options };
const complete: Partial<Viewer> = { ...old, privacy: "PRIVATE", options: { ...options, staffNameLanguage: "NATIVE" } };

/** Starts the app's side of it and answers how often the loaded screens were told to read again. */
async function start() {
  const qc = new QueryClient();
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { rerender, unmount } = renderHook(() => useCompleteViewer(), { wrapper });
  await act(async () => {});
  rerender();
  await act(async () => {});
  unmount();
  return invalidate.mock.calls.length;
}

beforeEach(() => {
  api.viewer.mockReset();
});
afterEach(signOut);

it("reads an account stored before a field existed once more, without a sync", async () => {
  const viewer = signIn(old);
  api.viewer.mockResolvedValue({ ...viewer, ...complete });
  expect(await start()).toBe(0);
  expect(api.viewer).toHaveBeenCalledTimes(1);
  expect(useAuth.getState().viewer).toMatchObject({ privacy: "PRIVATE", options: { staffNameLanguage: "NATIVE" } });
});

it("asks nothing for a complete account or without one", async () => {
  await start();
  signIn(complete);
  await start();
  expect(api.viewer).not.toHaveBeenCalled();
});

it("keeps the stored account when it cannot be read, and tries once per start", async () => {
  const viewer = signIn(old);
  api.viewer.mockRejectedValue("anilist.rateLimited");
  await start();
  expect(api.viewer).toHaveBeenCalledTimes(1);
  expect(useAuth.getState().viewer).toEqual(viewer);
});

it("has the scores read again when the account came back with another format", async () => {
  const viewer = signIn(old);
  api.viewer.mockResolvedValue({ ...viewer, ...complete, mediaListOptions: { scoreFormat: "POINT_100" } });
  expect(await start()).toBe(1);
});
