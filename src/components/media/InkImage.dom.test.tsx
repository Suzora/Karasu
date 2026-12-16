import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { InkImage } from "./InkImage";
import { forgetDrawn } from "@/lib/coverInk";

afterEach(forgetDrawn);
const img = (c: HTMLElement) => c.querySelector("img")!;

/** A cover's arrival, once per picture and session. */
describe("InkImage", () => {
  it("waits hidden, then soaks in when it has loaded", () => {
    const { container } = render(<InkImage src="a.jpg" />);
    expect(img(container)).toHaveClass("opacity-0");
    fireEvent.load(img(container));
    expect(img(container)).not.toHaveClass("opacity-0");
    expect(img(container)).toHaveClass("animate-ink-in");
  });

  it("shows a picture it has drawn before at once, as a row scrolled back does", () => {
    const first = render(<InkImage src="a.jpg" />);
    fireEvent.load(img(first.container));
    first.unmount();
    const { container } = render(<InkImage src="a.jpg" />);
    expect(img(container)).not.toHaveClass("opacity-0");
    fireEvent.load(img(container));
    expect(img(container)).not.toHaveClass("animate-ink-in");
  });

  it("shows a broken picture as broken rather than hiding it", () => {
    const { container } = render(<InkImage src="gone.jpg" />);
    fireEvent.error(img(container));
    expect(img(container)).not.toHaveClass("opacity-0");
  });
});
