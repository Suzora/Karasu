import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Titlebar from "@/components/shell/Titlebar";
import { renderWithProviders, signOut } from "@/test/render";

const closeButton = () => screen.getByRole("button", { name: "window.closeToTray" });

describe("Titlebar", () => {
  /** WebKitGTK calls the button hovered on return and repeats the pointer's last move there, wherever it is now. */
  it("drops the hover look with the window's focus and takes it back once the pointer moves there", () => {
    signOut();
    renderWithProviders(<Titlebar />);
    expect(closeButton().className).toContain("hover:bg-window-close");
    fireEvent.pointerMove(closeButton(), { clientX: 1255, clientY: 18 });
    fireEvent.blur(window);
    expect(closeButton().className).not.toContain("hover:");
    expect(screen.getByRole("button", { name: "window.minimize" }).className).not.toContain("hover:");
    fireEvent.pointerMove(closeButton(), { clientX: 1255, clientY: 18 });
    expect(closeButton().className).not.toContain("hover:");
    fireEvent.pointerMove(closeButton(), { clientX: 1254, clientY: 18 });
    expect(closeButton().className).toContain("hover:bg-window-close");
  });
});
