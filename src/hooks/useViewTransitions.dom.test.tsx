import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { HERO_ATTR, useGoBack, useViewTransitions } from "./useViewTransitions";
import { openedCover } from "@/lib/openedCover";
import { renderWithProviders } from "@/test/render";
import { usePlatform, type PlatformInfo } from "@/stores/platform";

// Inside the app, which is the only place the platform's answer gates anything.
vi.mock("@/api/anilist", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const platform = (viewTransitions: boolean): PlatformInfo => ({
  os: "linux",
  appImage: true,
  flatpak: false,
  storeUpdates: false,
  viewTransitions,
});

function Links() {
  useViewTransitions();
  const { pathname } = useLocation();
  return (
    <>
      <output>{pathname}</output>
      {/* Stands in for a link that closes its overlay and navigates itself. */}
      <a href="#/user/own" data-own-navigation onClick={(e) => e.preventDefault()}>
        own
      </a>
      <a href="#/user/plain">plain</a>
    </>
  );
}

/** A card whose cover links to a title, beside a way back. */
function Cover({ veiled = false }: { veiled?: boolean }) {
  const back = useGoBack();
  return (
    <>
      <Links />
      <a href="#/media/7">
        <img data-testid="cover" alt="" src="https://img.example/7.jpg" className={veiled ? "veil" : ""} {...{ [HERO_ATTR]: "" }} />
      </a>
      <button onClick={back}>back</button>
    </>
  );
}

/** The route each update callback had committed when it finished, which is the page the new snapshot would show. */
let updates: Promise<string | null | undefined>[] = [];
const start = vi.fn((update: () => Promise<void> | void) => {
  const result = update();
  // Read in the same microtask the browser would take the snapshot in, before anything else gets to render.
  const done = result instanceof Promise ? result.then(() => document.querySelector("output")?.textContent) : Promise.resolve(document.querySelector("output")?.textContent);
  updates.push(done);
  return { ready: done, finished: done };
});

beforeEach(() => {
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  usePlatform.setState({ info: platform(true) });
});
afterEach(() => {
  updates = [];
  start.mockClear();
  Reflect.deleteProperty(document, "startViewTransition");
  usePlatform.setState({ info: null });
});

/** The document-level click hook that wraps in-app navigation in a View Transition. */
describe("useViewTransitions", () => {
  it("takes over a plain in-app link, and stands aside for one that navigates itself", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Links />);
    await user.click(screen.getByText("own"));
    expect(start).not.toHaveBeenCalled();
    await user.click(screen.getByText("plain"));
    expect(start).toHaveBeenCalledTimes(1);
  });

  /** The router commits inside `startTransition`, so the new snapshot has to wait for the commit, not a `flushSync`. */
  it("holds the new snapshot until the route has committed", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Links />);
    await user.click(screen.getByText("plain"));
    expect(updates).toHaveLength(1);
    expect(await updates[0]).toBe("/user/plain");
  });

  /** WebKitGTK without GPU compositing crashes the web process on `startViewTransition`, so the router navigates alone. */
  it("leaves the click to the router where the WebView cannot draw a transition", () => {
    usePlatform.setState({ info: platform(false) });
    renderWithProviders(<Links />);
    // Not cancelled: the click stays the router's, as it is with Reduce motion on.
    expect(fireEvent.click(screen.getByText("plain"))).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  it("leaves the click to the router until the platform has answered", () => {
    usePlatform.setState({ info: null });
    renderWithProviders(<Links />);
    // Not cancelled: the click stays the router's, as it is with Reduce motion on.
    expect(fireEvent.click(screen.getByText("plain"))).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  /** The page shows the cover it was opened by until its own has loaded, whether or not anything moved. */
  it("remembers the cover a title was opened by, and cleans up after the move", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Cover />);
    const cover = screen.getByTestId("cover");
    Object.defineProperties(cover, { complete: { value: true }, naturalWidth: { value: 100 } });
    await user.click(cover);
    expect(start).toHaveBeenCalledTimes(1);
    expect(await updates[0]).toBe("/media/7");
    window.location.hash = "#/media/7";
    expect(openedCover()).toBe("https://img.example/7.jpg");
    await vi.waitFor(() => expect(document.documentElement).not.toHaveAttribute("data-move"));
    expect(cover.style.viewTransitionName).toBeFalsy();
    window.location.hash = "";
  });

  it("opens a veiled cover like any other page, without showing it", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Cover veiled />);
    const cover = screen.getByTestId("cover");
    Object.defineProperties(cover, { complete: { value: true }, naturalWidth: { value: 100 } });
    await user.click(cover);
    window.location.hash = "#/media/7";
    expect(openedCover()).toBeNull();
    window.location.hash = "";
  });

  it("goes back plainly from a page that is no title", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Cover />);
    await user.click(screen.getByText("plain"));
    await updates[0];
    start.mockClear();
    await user.click(screen.getByText("back"));
    expect(start).not.toHaveBeenCalled();
    expect(await screen.findByText("/")).toBeInTheDocument();
  });
});

/** Closing waits up to a quarter second for the list to scroll back, and another click can end the move meanwhile. */
describe("a closing move that is overtaken", () => {
  function Title() {
    const back = useGoBack();
    return (
      <>
        <Links />
        <main id="main">
          <img alt="" data-lid="" />
          <a href="#/media/7">
            <img data-testid="cover" alt="" src="https://img.example/7.jpg" {...{ [HERO_ATTR]: "" }} />
          </a>
        </main>
        <button onClick={back}>back</button>
      </>
    );
  }
  const rect = (x: number, y: number, width: number, height: number) =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;
  const box = vi.spyOn(Element.prototype, "getBoundingClientRect");
  const animations: { pseudo: string | null | undefined; cancelled: boolean }[] = [];
  beforeEach(() => {
    box.mockImplementation(function (this: Element) {
      return this.id === "main" ? rect(0, 0, 1000, 800) : rect(100, 100, 100, 150);
    });
    animations.length = 0;
    Element.prototype.animate = vi.fn((_frames, options: KeyframeAnimationOptions) => {
      const one = { pseudo: options.pseudoElement, cancelled: false };
      animations.push(one);
      return { cancel: () => (one.cancelled = true), finished: Promise.resolve() } as unknown as Animation;
    }) as typeof Element.prototype.animate;
    window.location.hash = "#/media/7";
  });
  afterEach(() => {
    box.mockReset();
    Reflect.deleteProperty(Element.prototype, "animate");
    window.location.hash = "";
  });

  /** Starts the close with its transition held open, as a running animation would hold it. */
  async function startClosing() {
    start.mockImplementationOnce((update) => ({ ready: Promise.resolve(update()).then(() => "/"), finished: new Promise(() => {}) }));
    render(
      <MemoryRouter initialEntries={["/user/before", "/media/7"]}>
        <Title />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("back"));
    // Polled closely, since the lid is up two frames later.
    await vi.waitFor(() => expect(animations).not.toHaveLength(0), { interval: 1 });
  }
  const lids = () => document.querySelectorAll(".karasu-lid-stage").length;

  it("lays the lid down when nothing comes in between", async () => {
    await startClosing();
    await vi.waitFor(() => expect(lids()).toBe(1));
    fireEvent.click(screen.getByText("plain"));
    expect(lids()).toBe(0);
  });

  it("leaves no lid over the page and no cover hidden when a click ended it first", async () => {
    await startClosing();
    fireEvent.click(screen.getByText("plain"));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(lids()).toBe(0);
    expect(screen.getByTestId("cover").style.visibility).toBe("");
    expect(animations.filter((a) => a.pseudo?.includes("old") && !a.cancelled)).toHaveLength(0);
  });
});
