import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listResult } from "@/test/fixtures";
import { signIn, signOut } from "@/test/render";
import { useToast } from "@/stores/toast";

const api = vi.hoisted(() => ({ calls: [] as string[], viewer: vi.fn(), list: vi.fn() }));

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  flushQueue: () => {
    api.calls.push("flush");
    return Promise.resolve(0);
  },
  refreshViewer: () => {
    api.calls.push("viewer");
    return api.viewer();
  },
  fetchMediaList: (_user: number, type: string) => {
    api.calls.push(`list ${type}`);
    return api.list();
  },
}));

import { useManualSync } from "./useManualSync";

/** Mounts the hook as every sync surface does and runs one sync. */
async function sync() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useManualSync(), { wrapper });
  await act(() => result.current.sync());
}

beforeEach(() => {
  api.calls.length = 0;
  api.list.mockReset().mockResolvedValue(listResult([]));
  const viewer = signIn();
  api.viewer.mockReset().mockResolvedValue(viewer);
});
afterEach(() => {
  signOut();
  useToast.setState({ toast: null });
});

/** Rust asks for scores in the format of the viewer it last stored, so the viewer has to be current before the lists. */
describe("useManualSync", () => {
  it("reads the account before the lists whose scores follow its format", async () => {
    await sync();
    expect(api.calls).toEqual(["flush", "viewer", "list ANIME", "list MANGA"]);
  });

  it("still fetches the lists when the account cannot be read, and says the sync failed", async () => {
    api.viewer.mockRejectedValue("anilist.rateLimited");
    await sync();
    expect(api.calls).toContain("list MANGA");
    expect(useToast.getState().toast?.text).toBe("sync.failed");
  });
});
