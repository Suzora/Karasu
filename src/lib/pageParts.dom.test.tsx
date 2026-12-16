import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { pageParts } from "./pageParts";

afterEach(() => void vi.restoreAllMocks());

/** jsdom lays nothing out, so each element names its box as `x,y,w,h`. */
function boxes() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const [x, y, w, h] = (this.dataset.box ?? "0,0,0,0").split(",").map(Number);
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) };
  });
}

/** The blocks of a page that glide in one by one behind the wing. */
describe("pageParts", () => {
  it("goes through the wrappers down to the cards, in reading order, and leaves out what is not on screen", () => {
    boxes();
    const { container } = render(
      <main data-box="0,0,1000,800">
        <div data-box="0,0,1000,800">
          <h1 id="title" data-box="0,0,300,40">Title</h1>
          <div data-box="0,60,1000,740">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} id={`c${i}`} data-box={`${(i % 3) * 300},${60 + Math.floor(i / 3) * 400},280,380`} />
            ))}
          </div>
        </div>
      </main>,
    );
    const ids = pageParts(container.querySelector("main")!).map((el) => el.id);
    expect(ids).toEqual(["title", "c0", "c1", "c2", "c3", "c4", "c5"]);
  });

  it("never moves the cover a title has just opened with", () => {
    boxes();
    const { container } = render(
      <main data-box="0,0,1000,800">
        <div data-box="0,0,300,800">
          <div id="cover" data-box="0,0,300,400" />
          <p id="facts" data-box="0,420,300,100" />
        </div>
        <p id="text" data-box="320,0,600,300" />
      </main>,
    );
    const parts = pageParts(container.querySelector("main")!, container.querySelector("#cover"));
    expect(parts.map((el) => el.id)).toEqual(["text", "facts"]);
  });
});
