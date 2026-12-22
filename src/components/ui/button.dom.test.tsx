import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button, buttonClass } from "./button";

/** The text button the 2026-10-17 foundation takes from Material: a pill in the accent's text shade, no underline. */
describe("Button text variant", () => {
  it("is a pill in the accent's text shade with a state layer under the pointer", () => {
    render(<Button variant="text">Show all</Button>);
    expect(screen.getByRole("button", { name: "Show all" })).toHaveClass("rounded-full", "text-accent-400", "hover:bg-accent-400/10");
  });

  it("spells the same classes for a link", () => {
    expect(buttonClass("text").split(" ")).toEqual(expect.arrayContaining(["rounded-full", "text-accent-400"]));
  });

  /** A label in a long language can take two lines on a narrow phone, and the button has to hold both. */
  it.each(["default", "control", "sm", "text"] as const)("grows with a wrapped label at size %s", (size) => {
    render(<Button size={size}>Write a review</Button>);
    const button = screen.getByRole("button", { name: "Write a review" });
    expect(button.className).toMatch(/(^| )min-h-/);
    expect(button.className).not.toMatch(/(^| )h-/);
    expect(button).toHaveClass("text-center");
  });
});
