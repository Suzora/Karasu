import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/api/anilist";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const rows = vi.hoisted(() => ({ now: [] as unknown[] }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  getNotifications: () => Promise.resolve(rows.now),
}));
vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  siteNotifCount: () => Promise.resolve(0),
}));

import { useNotifBadge } from "./useNotifBadge";
import { useNotifications } from "./useNotifications";

const row = (id: number): AppNotification =>
  ({ id, kind: "sequel", title: `Row ${id}`, body: "", createdMs: 1, mediaId: id, read: false }) as AppNotification;

function Probe() {
  const badge = useNotifBadge();
  const { groups, unread } = useNotifications({ active: true, source: "karasu" });
  return <p data-testid="out">{`${badge}/${unread}/${groups.flatMap((g) => g.items).length}`}</p>;
}

const shown = () => screen.getByTestId("out").textContent;

/** Rust forgets an account's rows as it leaves, and nothing but the change of account says so. */
describe("the bell and its badge after a change of account", () => {
  beforeEach(() => {
    rows.now = [row(1), row(2)];
    signIn({ id: 1 });
  });
  afterEach(() => signOut());

  it("drop the rows of the account that signed out", async () => {
    renderWithProviders(<Probe />);
    await waitFor(() => expect(shown()).toBe("2/2/2"));
    rows.now = [];
    act(() => signOut());
    await waitFor(() => expect(shown()).toBe("0/0/0"));
  });

  it("drop them for another account, and for a new sign-in of the same one", async () => {
    renderWithProviders(<Probe />);
    await waitFor(() => expect(shown()).toBe("2/2/2"));
    rows.now = [row(3)];
    act(() => void signIn({ id: 2 }));
    await waitFor(() => expect(shown()).toBe("1/1/1"));
    rows.now = [];
    act(() => void signIn({ id: 2 }));
    await waitFor(() => expect(shown()).toBe("0/0/0"));
  });
});
