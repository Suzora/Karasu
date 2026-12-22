import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, useSearchParams } from "react-router";
import { Star, Tags } from "lucide-react";
import type { ReactNode } from "react";
import { StatusPicker } from "@/components/list/StatusNav";
import { SectionPicker } from "@/components/stats/SectionNav";
import Forum from "@/pages/Forum";
import { signIn, signOut } from "@/test/render";

/** A choice in a page's phone sheet writes the URL on the page's own history entry, never on the sheet's. */

vi.mock("@/hooks/usePhoneShell", () => ({ usePhoneShell: () => true }));

const onSheetEntry = () => (window.history.state as { karasuBack?: number } | null)?.karasuBack !== undefined;
const at = () => window.location.pathname + window.location.search;

/** Two entries deep, so one Back tells the page's own entry from one the sheet left behind. */
function open(ui: ReactNode) {
  window.history.replaceState(null, "", "/start");
  window.history.pushState(null, "", "/page");
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <BrowserRouter>{ui}</BrowserRouter>
    </QueryClientProvider>,
  );
}

/** Which entry each URL write landed on, read as it happens, since the unwinding hides it a moment later. */
let onSheet: boolean[] = [];

beforeEach(() => {
  onSheet = [];
  signIn();
  for (const name of ["pushState", "replaceState"] as const) {
    const real = window.history[name].bind(window.history);
    vi.spyOn(window.history, name).mockImplementation((state, unused, url) => {
      if (String(url ?? "").includes("pick=") || String(url ?? "").includes("lens=")) onSheet.push(onSheetEntry());
      real(state, unused, url);
    });
  }
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  signOut();
  await waitFor(() => {
    if (onSheetEntry()) throw new Error("a sheet's history entry is still unwinding");
  });
});

function Sections() {
  const [params, setParams] = useSearchParams();
  const items = [
    { value: "ratings", label: "Ratings", icon: Star },
    { value: "tags", label: "Tags", icon: Tags },
  ];
  return <SectionPicker label="Sections" items={items} value={params.get("pick") ?? "ratings"} onChange={(pick) => setParams({ pick }, { replace: true })} />;
}

function Statuses({ replace }: { replace: boolean }) {
  const [, setParams] = useSearchParams();
  const pick = (value: string) => setParams({ pick: value }, { replace });
  const counts = { CURRENT: 1, REPEATING: 0, COMPLETED: 0, PAUSED: 0, DROPPED: 0, PLANNING: 0 };
  return (
    <StatusPicker
      type="ANIME"
      value="CURRENT"
      counts={counts}
      onChange={pick}
      lists={["Favs"]}
      list=""
      onList={pick}
      care={{ count: 1, on: false, onOpen: () => pick("care") }}
    />
  );
}

async function choose(field: RegExp, role: "tab" | "button", name: RegExp, url: string) {
  fireEvent.click(screen.getByRole("button", { name: field }));
  await waitFor(() => expect(onSheetEntry()).toBe(true));
  fireEvent.click(screen.getByRole(role, { name }));
  await waitFor(() => expect(at()).toBe(url));
  await waitFor(() => expect(onSheetEntry()).toBe(false));
  expect(onSheet).toEqual([false]);
}

async function back(to: string) {
  window.history.back();
  await waitFor(() => expect(at()).toBe(to));
}

describe("a page's phone sheet and history", () => {
  it("replaces the page's entry with the section chosen", async () => {
    open(<Sections />);
    await choose(/^Sections: Ratings/, "tab", /^Tags/, "/page?pick=tags");
    await back("/start");
  });

  it.each([
    ["tab", /status\.ANIME\.PAUSED/, "PAUSED"],
    ["button", /^Favs/, "Favs"],
    ["button", /^care\.title/, "care"],
  ] as const)("replaces the page's entry with a %s chosen among the statuses: %s", async (role, name, value) => {
    open(<Statuses replace />);
    await choose(/list\.statusPick/, role, name, `/page?pick=${value}`);
    await back("/start");
  });

  it("pushes the page that tidies the list right above the list", async () => {
    open(<Statuses replace={false} />);
    await choose(/list\.statusPick/, "button", /^care\.title/, "/page?pick=care");
    await back("/page");
    expect(onSheetEntry()).toBe(false);
  });

  it("replaces the forum's entry with the lens chosen", async () => {
    open(<Forum />);
    await choose(/forum\.viewPick/, "button", /^forum\.lensSubscribed/, "/page?lens=subscribed");
    await back("/start");
  });
});
