import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { renderWithProviders } from "@/test/render";
import { checkA11y } from "@/test/a11y";
import { Description } from "./Description";

const phone = vi.hoisted(() => ({ on: false }));
const api = vi.hoisted(() => ({
  translationPack: vi.fn(),
  fetchTranslationPack: vi.fn(),
  followTranslationPack: vi.fn(),
  cancelTranslationPack: vi.fn(),
  translateHtml: vi.fn(),
}));
vi.mock("@/hooks/usePhoneShell", () => ({ usePhoneShell: () => phone.on }));
vi.mock("@/api/translation", () => api);
vi.mock("@/api/anilist", async (original) => ({ ...(await original<object>()), isTauri: true }));
vi.mock("@/lib/translateDescription", async (original) => ({ ...(await original<object>()), packFor: () => "de" }));

/** A promise the test settles by hand. */
function held<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
}

const answer = { ok: true, html: "A translated dog.", loadMs: 1, translateMs: 2 };
const user = () => userEvent.setup({ delay: null });
const button = (name: string) => screen.getByRole("button", { name });
const show = () => renderWithProviders(<Description html="A dog."><a href="#franchise">franchise</a></Description>);

/** The description's header button: it translates, fetches the pack the first time, and brings the original back. */
describe("Description", () => {
  beforeEach(() => {
    phone.on = false;
    api.translationPack.mockResolvedValue({ installed: true, download: 26_000_000, fetching: null });
    api.translateHtml.mockResolvedValue(answer);
    api.cancelTranslationPack.mockResolvedValue(null);
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps the heading, the text and the link without a button where no pack exists", async () => {
    api.translationPack.mockResolvedValue(null);
    show();
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "detail.description" })).toBeInTheDocument();
    expect(screen.getByText("A dog.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "franchise" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([["no WebAssembly", undefined], ["no SIMD", { validate: () => false }]])("offers nothing on a device with %s", async (_, engine) => {
    vi.stubGlobal("WebAssembly", engine);
    show();
    await act(async () => {});
    expect(screen.getByText("A dog.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(api.translationPack).not.toHaveBeenCalled();
  });

  it("translates at once with the pack there, and the same button goes back and forth", async () => {
    show();
    const trigger = await screen.findByRole("button", { name: "detail.translate" });
    await user().click(trigger);
    expect(await screen.findByText("A translated dog.")).toBeInTheDocument();
    expect(screen.getAllByText("detail.translateMachine")).not.toHaveLength(0);
    expect(button("detail.translateShowOriginal")).toBe(trigger);
    await user().click(trigger);
    expect(screen.getByText("A dog.")).toBeInTheDocument();
    await user().click(trigger);
    expect(screen.getByText("A translated dog.")).toBeInTheDocument();
    expect(api.translateHtml).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("asks before the first fetch, then translates and closes the panel (phone: %s)", async (on) => {
    phone.on = on;
    api.translationPack.mockResolvedValue({ installed: false, download: 26_000_000, fetching: null });
    const fetch = held<void>();
    let told: (share: number) => void = () => {};
    api.fetchTranslationPack.mockImplementation((_: string, progress: typeof told) => ((told = progress), fetch.promise));
    const { baseElement } = show();
    const trigger = await screen.findByRole("button", { name: "detail.translate" });
    await user().click(trigger);
    expect(await screen.findByText(/^detail\.translatePack:.*"size":26/)).toBeInTheDocument();
    expect(api.fetchTranslationPack).not.toHaveBeenCalled();
    expect(await checkA11y(baseElement)).toHaveNoViolations();
    await user().click(button("detail.translateFetch"));
    act(() => told(0.42));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
    await act(async () => fetch.resolve());
    expect(await screen.findByText("A translated dog.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
  });

  it("shows the fetch another title started, and translates nothing by itself once it is done", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 40_000_000, fetching: 10_000_000 });
    const fetch = held<void>();
    let told: (share: number) => void = () => {};
    api.followTranslationPack.mockImplementation((_: string, progress: typeof told) => ((told = progress), fetch.promise));
    const { container } = show();
    const trigger = await screen.findByRole("button", { name: "detail.translate" });
    expect(container.querySelector("[data-translate]")).toHaveAttribute("data-translate", "fetching");
    await user().click(trigger);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    act(() => told(0.6));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");
    await act(async () => fetch.resolve());
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
    expect(api.fetchTranslationPack).not.toHaveBeenCalled();
    expect(api.translateHtml).not.toHaveBeenCalled();
    await user().click(button("detail.translate"));
    expect(await screen.findByText("A translated dog.")).toBeInTheDocument();
  });

  it("stops the fetch another title started, and names its failure like its own", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 40_000_000, fetching: 0 });
    const fetch = held<void>();
    api.followTranslationPack.mockReturnValue(fetch.promise);
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("button", { name: "common.cancel" }));
    expect(api.cancelTranslationPack).toHaveBeenCalledTimes(1);
    await act(async () => fetch.reject("network: gone"));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.network");
  });

  it("does not wait for a fetch whose pack has arrived meanwhile", async () => {
    api.translationPack.mockResolvedValue({ installed: true, download: 40_000_000, fetching: 40_000_000 });
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    expect(await screen.findByText("A translated dog.")).toBeInTheDocument();
    expect(api.followTranslationPack).not.toHaveBeenCalled();
  });

  it("stops a fetch without calling it a failure", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 26_000_000, fetching: null });
    const fetch = held<void>();
    api.fetchTranslationPack.mockReturnValue(fetch.promise);
    api.cancelTranslationPack.mockImplementation(async () => fetch.reject("cancelled: stopped"));
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("button", { name: "detail.translateFetch" }));
    await user().click(await screen.findByRole("button", { name: "common.cancel" }));
    expect(api.cancelTranslationPack).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.translateHtml).not.toHaveBeenCalled();
  });

  it("says why a fetch failed, in the panel while it is open and under the text once it is closed", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 26_000_000, fetching: null });
    api.fetchTranslationPack.mockRejectedValue("network: gone");
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("button", { name: "detail.translateFetch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.network");
    expect(button("detail.translateFetch")).toBeInTheDocument();
    await user().keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("detail.translateFailed.network");
  });

  it("says in words that the pack could not be saved, and never what the system said", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 26_000_000, fetching: null });
    api.fetchTranslationPack.mockRejectedValue("disk: No space left on device (os error 28)");
    const { baseElement } = show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("button", { name: "detail.translateFetch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.disk");
    expect(baseElement).not.toHaveTextContent("os error");
  });

  it("says that Mozilla no longer offers the pack, and nothing about the connection", async () => {
    api.translationPack.mockResolvedValue({ installed: false, download: 26_000_000, fetching: null });
    api.fetchTranslationPack.mockRejectedValue("gone: the store answered 404 Not Found");
    const { baseElement } = show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("button", { name: "detail.translateFetch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.gone");
    expect(baseElement).not.toHaveTextContent("404");
  });

  it("calls a pack that cannot be read a failed translation, not a failed save", async () => {
    api.translateHtml.mockRejectedValue("disk: Access is denied. (os error 5)");
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.other");
  });

  it("names a failed translation under the text and leaves the original standing", async () => {
    api.translateHtml.mockRejectedValue(new Error("worker"));
    show();
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.other");
    expect(screen.getByText("A dog.")).toBeInTheDocument();
  });

  it("opens a link of the translation where the original leads, and never shows the engine a target", async () => {
    api.translateHtml.mockResolvedValue({ ...answer, html: 'Read <a id="l0">that page</a> at link1.com.' });
    const { container } = renderWithProviders(<Description html={'See <a href="https://a.example/1234">her page</a> on anilist.co/character/4899.'} />);
    await user().click(await screen.findByRole("link", { name: "her page" }));
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    await user().click(await screen.findByRole("link", { name: "that page" }));
    expect(vi.mocked(openUrl).mock.calls).toEqual([["https://a.example/1234"], ["https://a.example/1234"]]);
    expect(container).toHaveTextContent("Read that page at anilist.co/character/4899.");
    expect(screen.queryByText("detail.translateNumbers")).not.toBeInTheDocument();
    expect(api.translateHtml.mock.calls[0][1]).not.toMatch(/example|4899/);
  });

  it.each(["Read that page at link1.com.", 'Read <a id="l0">that page</a>.'])("keeps the original and says so when a link or an address was lost: %s", async (html) => {
    api.translateHtml.mockResolvedValue({ ...answer, html });
    renderWithProviders(<Description html={'See <a href="https://a.example/1">her page</a> on anilist.co/character/4899.'} />);
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("detail.translateFailed.other");
    expect(screen.getByRole("link", { name: "her page" })).toBeInTheDocument();
  });

  it("says so when a number did not survive the translation", async () => {
    api.translateHtml.mockResolvedValue({ ...answer, html: "In 208, a dog." });
    renderWithProviders(<Description html="In 2085, a dog." />);
    await user().click(await screen.findByRole("button", { name: "detail.translate" }));
    expect(await screen.findByText("detail.translateNumbers")).toBeInTheDocument();
    await user().click(button("detail.translateShowOriginal"));
    expect(screen.queryByText("detail.translateNumbers")).not.toBeInTheDocument();
  });
});
