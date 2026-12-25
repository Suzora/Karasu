import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { checkA11y } from "@/test/a11y";
import { useToast } from "@/stores/toast";
import { TranslationPacks } from "./TranslationPacks";

const api = vi.hoisted(() => ({ translationPacks: vi.fn(), removeTranslationPack: vi.fn(), onTranslationPacksChanged: vi.fn() }));
vi.mock("@/api/translation", () => api);
vi.mock("@/api/anilist", async (original) => ({ ...(await original<object>()), isTauri: true }));

const GERMAN = { lang: "de", size: 36_719_532 };
const SPANISH = { lang: "es", size: 36_576_277 };
const rows = () => screen.queryAllByRole("group");
const press = async (row: HTMLElement) => userEvent.setup({ delay: null }).click(within(row).getByRole("button", { name: "common.remove" }));

/** What Rust says once a fetch has put a pack in its place. */
let arrived = () => {};
const stop = vi.fn();

/** The language packs on this device, one row each under the app's language, and nothing where there is none. */
describe("TranslationPacks", () => {
  beforeEach(() => {
    api.translationPacks.mockResolvedValue([GERMAN, SPANISH]);
    api.removeTranslationPack.mockResolvedValue(null);
    api.onTranslationPacksChanged.mockImplementation(async (changed: () => void) => {
      arrived = changed;
      return stop;
    });
  });
  afterEach(() => useToast.setState({ toast: null }));

  it("draws nothing without a pack", async () => {
    api.translationPacks.mockResolvedValue([]);
    const { container } = renderWithProviders(<TranslationPacks />);
    await act(async () => {});
    expect(rows()).toHaveLength(0);
    expect(container.querySelector("button")).toBeNull();
  });

  it("removes the pack whose row is pressed, says so, and keeps the other", async () => {
    const { container } = renderWithProviders(<TranslationPacks />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toHaveTextContent('"size":37');
    expect(await checkA11y(container)).toHaveNoViolations();
    api.translationPacks.mockResolvedValue([GERMAN]);
    await press(rows()[1]);
    expect(api.removeTranslationPack).toHaveBeenCalledExactlyOnceWith("es");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveAccessibleName(/German|Deutsch/);
    expect(useToast.getState().toast?.text).toMatch(/^settings\.packRemoved:/);
  });

  it.each([
    ["disk: Access is denied. (os error 5)", "settings.packRemoveDisk"],
    ["busy: this pack is being fetched", "detail.translateFailed.busy"],
    ["something nobody foresaw", undefined],
  ])("keeps the row and gives the reason in words when the pack could not be removed: %s", async (error, detail) => {
    api.removeTranslationPack.mockRejectedValue(error);
    renderWithProviders(<TranslationPacks />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    await press(rows()[0]);
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: "error", detail }));
    expect(useToast.getState().toast?.text).toMatch(/^settings\.packRemoveFailed:.*(German|Deutsch)/);
    expect(rows()).toHaveLength(2);
  });

  it("draws the row of a pack that arrives while the settings are open, and stops listening when they close", async () => {
    api.translationPacks.mockResolvedValue([SPANISH]);
    const { unmount } = renderWithProviders(<TranslationPacks />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    api.translationPacks.mockResolvedValue([GERMAN, SPANISH]);
    await act(async () => arrived());
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toHaveAccessibleName(/German|Deutsch/);
    unmount();
    await waitFor(() => expect(stop).toHaveBeenCalledOnce());
  });

  it("reads the packs only once it listens, so none that arrives in between is missed", async () => {
    let listening = () => {};
    api.onTranslationPacksChanged.mockReturnValue(new Promise((resolve) => (listening = () => resolve(stop))));
    renderWithProviders(<TranslationPacks />);
    await act(async () => {});
    expect(api.translationPacks).not.toHaveBeenCalled();
    await act(async () => listening());
    expect(rows()).toHaveLength(2);
  });
});
