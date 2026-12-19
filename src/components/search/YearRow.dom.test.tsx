import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { YearRow } from "./YearRow";

const user = () => userEvent.setup({ delay: null });

/** The year filter: one row naming the span, with two thumbs folded under it. */
describe("YearRow", () => {
  it("names a single year, a span and an open end, and nothing as any", () => {
    const { rerender } = renderWithProviders(<YearRow value="1999" max={2027} onChange={vi.fn()} />);
    const row = () => screen.getByRole("button", { name: /search\.yearLabel/ });
    expect(row()).toHaveTextContent("1999");
    rerender(<YearRow value="1990-1999" max={2027} onChange={vi.fn()} />);
    expect(row()).toHaveTextContent("search.rangeBoth");
    rerender(<YearRow value="-1980" max={2027} onChange={vi.fn()} />);
    expect(row()).toHaveTextContent("search.rangeTo");
    rerender(<YearRow value="" max={2027} onChange={vi.fn()} />);
    expect(row()).toHaveTextContent("search.any");
  });

  it("moves by the keyboard, a year at a time and a decade with Page Up", async () => {
    const onChange = vi.fn();
    renderWithProviders(<YearRow value="1990-1999" max={2027} onChange={onChange} />);
    await user().click(screen.getByRole("button", { name: /search\.yearLabel/ }));
    const [from, to] = screen.getAllByRole("slider");
    expect(from).toHaveAccessibleName("search.rangeMin");
    expect(to).toHaveAccessibleName("search.rangeMax");
    fireEvent.keyDown(from, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("1991-1999");
    fireEvent.keyDown(to, { key: "PageUp" });
    expect(onChange.mock.lastCall?.[0]).toMatch(/-2009$/);
  });
});
