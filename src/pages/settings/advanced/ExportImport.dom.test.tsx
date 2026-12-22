import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { media } from "@/test/fixtures";
import { renderWithProviders, signOut, useLocalProfile } from "@/test/render";

const api = vi.hoisted(() => ({ open: vi.fn(), resolve: vi.fn(), save: vi.fn() }));
vi.mock("@/api/tauri", async (orig) => {
  const real = await orig<typeof import("@/api/tauri")>();
  return { ...real, commands: { ...real.commands, openText: api.open } };
});
vi.mock("@/api/queries", async (orig) => ({ ...(await orig<typeof import("@/api/queries")>()), resolveMalChunk: api.resolve }));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), saveListEntry: api.save }));

import { ImportSection } from "./ExportImport";

const row = (id: number, start: string, finish: string) => `<anime><series_animedb_id>${id}</series_animedb_id>
<my_status>Completed</my_status><my_start_date>${start}</my_start_date><my_finish_date>${finish}</my_finish_date></anime>`;

afterEach(() => signOut());

it("brings the start and finish dates of a MyAnimeList file into the list", async () => {
  useLocalProfile();
  const xml = `<myanimelist>${row(1, "2024-03-09", "2024-04-00")}${row(2, "0000-00-00", "0000-00-00")}</myanimelist>`;
  api.open.mockResolvedValue({ status: "ok", data: xml });
  api.resolve.mockResolvedValue([media({ id: 10, idMal: 1 }), media({ id: 20, idMal: 2 })]);
  api.save.mockResolvedValue({ queued: false, entry: null });
  renderWithProviders(<ImportSection />);
  await userEvent.click(screen.getByRole("button", { name: "settings.importMal" }));
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
  expect(api.save.mock.calls[0][0]).toMatchObject({
    mediaId: 10,
    startedAt: { year: 2024, month: 3, day: 9 },
    completedAt: { year: 2024, month: 4, day: null },
  });
  // No date in the file is no statement about one, so an entry already in the list keeps its own.
  expect(api.save.mock.calls[1][0]).toMatchObject({ mediaId: 20, startedAt: undefined, completedAt: undefined });
});
