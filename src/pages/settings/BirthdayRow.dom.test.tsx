import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { useBirthday } from "@/stores/birthday";
import { BirthdayRow } from "./BirthdayRow";

const KEY = "karasu-birthday";
const day = () => screen.getByRole("combobox", { name: "settings.birthdayDay" });
const month = () => screen.getByRole("combobox", { name: "settings.birthdayMonth" });

beforeEach(() => {
  localStorage.clear();
  useBirthday.setState({ birthday: null });
});

describe("BirthdayRow", () => {
  it("saves the date once both halves are chosen, and asks for no year", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<BirthdayRow />);
    await user.selectOptions(day(), "24");
    expect(localStorage.getItem(KEY)).toBeNull();
    await user.selectOptions(month(), "12");
    expect(useBirthday.getState().birthday).toEqual({ month: 12, day: 24 });
    expect(localStorage.getItem(KEY)).toBe("12-24");
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
  });

  it("moves a day the chosen month does not have to its last one", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<BirthdayRow />);
    await user.selectOptions(day(), "31");
    await user.selectOptions(month(), "2");
    expect(useBirthday.getState().birthday).toEqual({ month: 2, day: 29 });
  });

  it("forgets the date when it is removed", async () => {
    const user = userEvent.setup({ delay: null });
    useBirthday.getState().setBirthday({ month: 7, day: 3 });
    renderWithProviders(<BirthdayRow />);
    await user.click(screen.getByRole("button", { name: "settings.birthdayRemove" }));
    expect(useBirthday.getState().birthday).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
