import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Route, Routes } from "react-router";
import { useEffect, useState } from "react";
import { renderWithProviders } from "@/test/render";
import PageAnnouncer from "./PageAnnouncer";

function Late() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), 20);
    return () => clearTimeout(id);
  }, []);
  return ready ? <h1>Calendar</h1> : null;
}

describe("PageAnnouncer", () => {
  it("stays silent at the start and says a page's heading once it is there", async () => {
    renderWithProviders(
      <>
        <PageAnnouncer />
        <Link to="/calendar">go</Link>
        <main id="main">
          <Routes>
            <Route path="/" element={<h1>Overview</h1>} />
            <Route path="/calendar" element={<Late />} />
          </Routes>
        </main>
      </>,
      { route: "/" },
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await userEvent.setup({ delay: null }).click(screen.getByRole("link", { name: "go" }));
    await screen.findByRole("heading", { name: "Calendar" });
    expect(await screen.findByText("Calendar", { selector: "[role=status]" })).toBeInTheDocument();
  });
});
