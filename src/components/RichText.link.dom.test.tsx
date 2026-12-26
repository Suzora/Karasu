import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/social/Markdown";

/** A link holds one target, whatever its label contains; an anchor inside an anchor answered one click twice. */

const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

function Where() {
  return <output>{useLocation().pathname}</output>;
}

function press(source: string, label: string) {
  const { container } = render(
    <MemoryRouter>
      <Markdown source={source} by="app" />
      <Where />
    </MemoryRouter>,
  );
  expect(container.querySelectorAll("a"), source).toHaveLength(1);
  fireEvent.click(screen.getByText(label));
  return screen.getByRole("status").textContent;
}

describe("a link with a link in its label", () => {
  beforeEach(() => openUrl.mockReset());

  it("opens its own target once when the label is a URL", () => {
    for (const source of [
      "[https://example.com/a](https://example.com/b)",
      `<a href="https://example.com/b">https://example.com/a</a>`,
      `<a href="https://example.com/b">**[https://example.com/a](https://example.com/c)**</a>`,
    ]) {
      openUrl.mockReset();
      expect(press(source, "https://example.com/a")).toBe("/");
      expect(openUrl.mock.calls, source).toEqual([["https://example.com/b"]]);
      cleanup();
    }
  });

  it("keeps a mention in the label as words", () => {
    expect(press("[by @kyu](https://example.com/b)", "@kyu")).toBe("/");
    expect(openUrl.mock.calls).toEqual([["https://example.com/b"]]);
  });

  it("stays in the app when the target is a page of the app", () => {
    expect(press("[https://example.com/a](/anime/1)", "https://example.com/a")).toBe("/anime/1");
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("still links what stands in an <a> without a target", () => {
    expect(press("<a>https://example.com/a</a>", "https://example.com/a")).toBe("/");
    expect(openUrl.mock.calls).toEqual([["https://example.com/a"]]);
  });
});
