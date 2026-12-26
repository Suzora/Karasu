import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

/** Proves the bio image inlines under Tauri and falls back to the chip everywhere else. */
const fetches = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchBioImage: (url: string) => {
    fetches.count += 1;
    return Promise.resolve(`data:image/png;base64,AAAA#${encodeURIComponent(url)}`);
  },
}));

import { openUrl } from "@tauri-apps/plugin-opener";
import { useContentFilter } from "@/stores/contentFilter";
import { Markdown } from "./social/Markdown";

const draw = (source: string) => render(<Markdown source={source} by="app" />);

describe("an inlined bio image", () => {
  it("is inline-level, so a centred bio centres it", async () => {
    draw("~~~img(https://i.imgur.com/a.png)~~~");
    const img = await waitFor(() => {
      const el = document.querySelector("img");
      expect(el).not.toBeNull();
      return el!;
    });
    // `~~~centered~~~` is `text-align: center`, which does nothing to a block box, so the class is the assertion.
    const box = img.closest("button")!;
    expect(box.className).toContain("inline-block");
    expect(box.className).not.toMatch(/(^|\s)block(\s|$)/);
  });

  it("still only ever carries a data: src", async () => {
    draw("img(https://i.imgur.com/a.png)");
    await waitFor(() => expect(document.querySelector("img")).not.toBeNull());
    expect(document.querySelector("img")).toHaveAttribute("src", expect.stringMatching(/^data:/));
  });

  it("fetches one URL once across mounts, and a second URL once more", async () => {
    const before = fetches.count;
    const first = draw("img(https://i.imgur.com/once.png)");
    await waitFor(() => expect(document.querySelector("img")).not.toBeNull());
    first.unmount();
    draw("img(https://i.imgur.com/once.png) img(https://i.imgur.com/once.png)");
    await waitFor(() => expect(document.querySelectorAll("img")).toHaveLength(2));
    expect(fetches.count - before).toBe(1);
    draw("img(https://i.imgur.com/twice.png)");
    await waitFor(() => expect(document.querySelectorAll("img")).toHaveLength(3));
    expect(fetches.count - before).toBe(2);
  });

  /** The chip fallback is not re-tested here: `Markdown.dom.test.tsx` runs with `isTauri` false and covers it. */
});

describe("a stranger's picture", () => {
  const PICTURE = "img(https://i.imgur.com/veiled.png)";
  const stranger = { id: 7, isFollowing: false };
  const drawBy = (source: string, by: { id: number; isFollowing: boolean }) =>
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Markdown source={source} by={by} />} />
          <Route path="/media/:id" element={<p>the title</p>} />
        </Routes>
      </MemoryRouter>,
    );
  const picture = async () => {
    await waitFor(() => expect(document.querySelector("img")).not.toBeNull());
    return document.querySelector("img")!;
  };
  const show = () => screen.getByRole("button", { name: /settings\.blurReveal/ });

  beforeEach(() => {
    vi.mocked(openUrl).mockClear();
    useContentFilter.setState({ level: "strict" });
  });

  it("arrives veiled, and the press uncovers it without opening the browser", async () => {
    drawBy(PICTURE, stranger);
    expect(await picture()).toHaveClass("veil");
    fireEvent.click(show());
    expect(await picture()).not.toHaveClass("veil");
    expect(openUrl).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /settings\.blurReveal/ })).toBeNull();
  });

  it("uncovers one picture at a time", async () => {
    drawBy(`${PICTURE} img(https://i.imgur.com/other.png)`, stranger);
    await waitFor(() => expect(document.querySelectorAll("img.veil")).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: /settings\.blurReveal/ })[0]);
    expect(document.querySelectorAll("img.veil")).toHaveLength(1);
  });

  it("does not follow the link it stands in", async () => {
    drawBy("[img(https://i.imgur.com/linked.png)](https://anilist.co/anime/1)", stranger);
    await picture();
    fireEvent.click(show());
    expect(await picture()).not.toHaveClass("veil");
    expect(screen.queryByText("the title")).toBeNull();
    fireEvent.click(await picture());
    expect(screen.getByText("the title")).toBeInTheDocument();
  });

  it("is not covered twice behind a spoiler", async () => {
    drawBy(`~!${PICTURE}!~`, stranger);
    fireEvent.click(screen.getByRole("button", { name: "social.mdSpoiler" }));
    expect(await picture()).not.toHaveClass("veil");
  });

  it("shows at once from someone the viewer follows, and with the filter off", async () => {
    const followed = drawBy(PICTURE, { id: 7, isFollowing: true });
    expect(await picture()).not.toHaveClass("veil");
    followed.unmount();
    useContentFilter.setState({ level: "off" });
    drawBy(PICTURE, stranger);
    expect(await picture()).not.toHaveClass("veil");
  });
});
