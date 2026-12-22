import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MediaListEntry } from "@/api/types";
import { entry, listResult, media } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const ok = <T,>(data: T) => Promise.resolve({ status: "ok" as const, data });
const api = vi.hoisted(() => ({ old: vi.fn(), list: vi.fn(), one: vi.fn(), many: vi.fn(), keep: vi.fn(), restore: vi.fn(), restart: vi.fn(), language: vi.fn() }));
// The real setup module wires i18next to React, which the mocked `react-i18next` cannot serve.
vi.mock("@/i18n", () => ({ restoreLanguage: api.language }));
vi.mock("@/api/tauri", async (orig) => {
  const real = await orig<typeof import("@/api/tauri")>();
  return {
    ...real,
    commands: {
      ...real.commands,
      listBackups: () =>
        Promise.resolve({
          status: "ok",
          data: [
            { name: "karasu-20260102.db", at: 1_767_348_000, size: 2_097_152, kept: false },
            { name: "karasu-20260101.db", at: 1_767_261_600, size: 1_048_576, kept: false },
          ],
        }),
      readBackupLists: api.old,
      keepBackup: api.keep,
      restoreBackup: api.restore,
      restartAfterRestore: api.restart,
    },
  };
});
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  fetchMediaList: api.list,
  saveListEntry: api.one,
  bulkSaveEntries: api.many,
}));

import { identityChanged } from "@/api/anilist";
import { useTitleLanguage } from "@/stores/titleLanguage";
import { RestoreAssistant } from "./RestoreAssistant";

const show = (id: number, over: Partial<MediaListEntry>) =>
  entry({ id: id * 10, mediaId: id, notes: null, media: media({ id, title: { romaji: `Show ${id}`, english: null, native: null } }), ...over });
const lists = (...entries: MediaListEntry[]) => listResult(entries);

beforeEach(() => {
  signIn();
  for (const f of Object.values(api)) f.mockReset();
  api.keep.mockImplementation(() => ok(null));
  api.restore.mockImplementation(() => ok({ interface: "de", titles: "native" }));
  api.restart.mockImplementation(() => ok(null));
  api.language.mockResolvedValue(undefined);
  api.one.mockResolvedValue({ queued: false, entry: null });
  api.many.mockImplementation((e: unknown[]) => Promise.resolve(e.length));
  api.old.mockImplementation(() =>
    ok({ anime: lists(show(1, { status: "CURRENT" }), show(2, { status: "CURRENT" }), show(3, { status: "CURRENT" })).lists, manga: [], scoreFormat: "POINT_10" }),
  );
  api.list.mockImplementation((_u: number, type: string) =>
    Promise.resolve({
      ...(type === "ANIME" ? lists(show(1, { status: "DROPPED" }), show(2, { status: "DROPPED" })) : lists()),
      fromCache: false,
      pending: 0,
    }),
  );
});
afterEach(() => signOut());

const next = () => userEvent.click(screen.getByRole("button", { name: "restore.next" }));

describe("RestoreAssistant", () => {
  it("writes back only what was chosen, after keeping the present state", async () => {
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await next();
    await userEvent.click(await screen.findByRole("radio", { name: /2026.*1 MB/ }));
    await next();
    const box = await screen.findByRole("checkbox", { name: "Show 1" });
    expect(api.old).toHaveBeenCalledExactlyOnceWith("karasu-20260101.db");
    expect(api.list).toHaveBeenCalledWith(expect.anything(), "ANIME", { force: true });
    expect(screen.getAllByRole("checkbox", { checked: false })).toHaveLength(3);
    const write = screen.getByRole("button", { name: /^restore\.write/ });
    expect(write).toBeDisabled();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show 3" }));
    await userEvent.click(write);
    await screen.findByText(/restore\.written/);
    expect(api.keep).toHaveBeenCalledOnce();
    // The sidebar's counts read the cache and never fetch, so both lists are read again here.
    await waitFor(() => expect(api.list.mock.calls.filter((c) => !c[2]?.force).map((c) => c[1])).toEqual(["ANIME", "MANGA"]));
    expect(api.many).toHaveBeenCalledExactlyOnceWith([{ id: 10, mediaId: 1 }], { status: "CURRENT" });
    expect(api.one).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mediaId: 3, status: "CURRENT" }), expect.objectContaining({ id: 3 }));
  });

  it("compares with nothing while changes are still waiting to reach AniList", async () => {
    api.list.mockResolvedValue({ ...lists(), fromCache: false, pending: 1 });
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await next();
    await screen.findAllByRole("radio");
    await next();
    expect(await screen.findByText("restore.notSynced")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^restore\.write/ })).toBeNull();
  });

  it("says why a backup cannot be used, and asks AniList nothing for it", async () => {
    api.old.mockResolvedValue({ status: "error", error: "backup.otherAccount" });
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await next();
    await screen.findAllByRole("radio");
    await next();
    expect(await screen.findByRole("alert")).toHaveTextContent("restore.errOtherAccount");
    expect(api.list).not.toHaveBeenCalled();
  });

  it("says how far it got when AniList stops it partway", async () => {
    api.one.mockRejectedValue(new Error("anilist.rateLimited"));
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await next();
    await screen.findAllByRole("radio");
    await next();
    await userEvent.click(await screen.findByRole("button", { name: "restore.all" }));
    await userEvent.click(screen.getByRole("button", { name: /^restore\.write/ }));
    const said = await screen.findByRole("alert");
    expect(said).toHaveTextContent('"done":2');
    expect(said).toHaveTextContent('"total":3');
  });

  it("writes nothing more once another account is signed in", async () => {
    api.many.mockImplementation((e: unknown[]) => {
      identityChanged();
      return Promise.resolve(e.length);
    });
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await next();
    await screen.findAllByRole("radio");
    await next();
    await userEvent.click(await screen.findByRole("button", { name: "restore.all" }));
    await userEvent.click(screen.getByRole("button", { name: /^restore\.write/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("auth.accountChanged");
    expect(api.one).not.toHaveBeenCalled();
  });

  it("restores Karasu's own data only after the last step, and can be left before it", async () => {
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: /^restore\.data/ }));
    await next();
    await screen.findByRole("radio", { name: /2 MB/ });
    await next();
    expect(screen.getByText("restore.confirmKeeps")).toBeInTheDocument();
    expect(api.restore).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "restore.run" }));
    await waitFor(() => expect(api.restore).toHaveBeenCalledExactlyOnceWith("karasu-20260102.db"));
    expect(await screen.findByRole("status")).toHaveTextContent("restore.restarting");
    expect(api.restart).toHaveBeenCalledOnce();
  });

  it("hands both languages to this page before the restart, which reads them from here", async () => {
    const seen: unknown[] = [];
    api.restart.mockImplementation(() => {
      seen.push(api.language.mock.calls[0]?.[0], localStorage.getItem("karasu-title-language"));
      return ok(null);
    });
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: /^restore\.data/ }));
    await next();
    await screen.findByRole("radio", { name: /2 MB/ });
    await next();
    await userEvent.click(screen.getByRole("button", { name: "restore.run" }));
    await waitFor(() => expect(seen).toEqual(["de", "native"]));
    useTitleLanguage.getState().setLanguage("english");
  });

  it("restarts even when the language could not be loaded, since the data is already back", async () => {
    api.language.mockRejectedValue(new Error("no bundle"));
    renderWithProviders(<RestoreAssistant leaving={false} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: /^restore\.data/ }));
    await next();
    await screen.findByRole("radio", { name: /2 MB/ });
    await next();
    await userEvent.click(screen.getByRole("button", { name: "restore.run" }));
    await waitFor(() => expect(api.restart).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
