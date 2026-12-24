import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AniListUserOptions, UserProfile } from "@/api/social";
import { usePostRules } from "@/stores/postRules";
import { renderWithProviders, signIn, signOut } from "@/test/render";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const profile = vi.fn<() => Promise<UserProfile>>();
const update = vi.fn<(vars: Record<string, unknown>) => Promise<null>>(async () => null);
vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  userProfile: () => profile(),
  updateUser: (vars: Record<string, unknown>) => update(vars),
}));

import { AniListProfileSection } from "./AniListPane";

const withOptions = (options: Partial<AniListUserOptions>) =>
  ({
    id: 1,
    name: "Viewer",
    donatorTier: 0,
    options: {
      titleLanguage: "ROMAJI",
      displayAdultContent: false,
      airingNotifications: false,
      profileColor: "blue",
      timezone: null,
      activityMergeTime: 0,
      staffNameLanguage: "ROMAJI",
      restrictMessagesToFollowing: false,
      ...options,
    },
    mediaListOptions: { scoreFormat: "POINT_10", rowOrder: "score" },
  }) as unknown as UserProfile;

const SUBS = ["settings.alAdultSearch", "settings.alAdultQuickSearch", "settings.alAdultActivities"];

afterEach(() => signOut());

/** AniList's three adult sub-options only mean something while adult content is on, so they stand down without it. */
describe("the adult sub-options", () => {
  it("are switched off and disabled while adult content is off", async () => {
    signIn();
    profile.mockResolvedValue(withOptions({ displayAdultContent: false, includeAdultContentInSearch: true }));
    renderWithProviders(<AniListProfileSection />);
    for (const name of SUBS) expect(await screen.findByRole("switch", { name: new RegExp(name) })).toBeDisabled();
  });

  it("read the account's answer once adult content is on", async () => {
    signIn();
    profile.mockResolvedValue(
      withOptions({ displayAdultContent: true, includeAdultContentInSearch: true, displayAdultActivities: false }),
    );
    renderWithProviders(<AniListProfileSection />);
    const search = await screen.findByRole("switch", { name: /settings\.alAdultSearch/ });
    expect(search).toBeEnabled();
    expect(search).toBeChecked();
    expect(screen.getByRole("switch", { name: /settings\.alAdultActivities/ })).not.toBeChecked();
  });
});

/** The badge is a text others read beside the name, so it stands behind the posting rules like a post. */
describe("the supporter badge", () => {
  it("waits for the posting rules, and is saved once they are agreed to", async () => {
    signIn();
    usePostRules.setState({ agreed: null });
    profile.mockResolvedValue({ ...withOptions({}), donatorTier: 2, donatorBadge: "Donator" } as UserProfile);
    renderWithProviders(<AniListProfileSection />);
    const field = await screen.findByDisplayValue("Donator");
    fireEvent.blur(field, { target: { value: "Crow" } });
    expect(update).not.toHaveBeenCalled();
    const { asking } = usePostRules.getState();
    expect(asking?.next).toBe("save");
    asking?.send();
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith({ donatorBadge: "Crow" }));
  });
});

/** AniList follows a named zone through summer time, and refuses a bare offset for an account that has one. */
describe("the time zone", () => {
  const field = () => screen.findByRole<HTMLSelectElement>("combobox", { name: /settings\.alTimezone/ });

  it("shows the account's zone and saves another by its name", async () => {
    signIn();
    profile.mockResolvedValue(withOptions({ timezone: "+01:00", timezoneName: "Europe/Berlin" }));
    renderWithProviders(<AniListProfileSection />);
    expect(await field()).toHaveValue("Europe/Berlin");
    expect(within(await field()).queryByRole("option", { name: "+01:00" })).toBeNull();
    await userEvent.setup({ delay: null }).selectOptions(await field(), "America/New_York");
    await waitFor(() => expect(update).toHaveBeenCalledWith({ timezoneName: "America/New_York" }));
  });

  it("shows a bare offset until a zone is chosen, and never sends it back", async () => {
    signIn();
    profile.mockResolvedValue(withOptions({ timezone: "+02:00", timezoneName: null }));
    renderWithProviders(<AniListProfileSection />);
    expect(await field()).toHaveDisplayValue("+02:00");
    fireEvent.blur(await field());
    expect(update).not.toHaveBeenCalled();
  });
});

/** Above two weeks AniList merges always, so a stored value has no upper bound the field may cut it to. */
describe("the merge time", () => {
  const field = () => screen.findByRole("spinbutton", { name: /settings\.alMergeTime/ });

  it("leaves a long merge time alone when the field is only visited", async () => {
    signIn();
    profile.mockResolvedValue(withOptions({ activityMergeTime: 29160 }));
    renderWithProviders(<AniListProfileSection />);
    fireEvent.blur(await field());
    expect(update).not.toHaveBeenCalled();
  });

  it("saves a week as typed", async () => {
    signIn();
    profile.mockResolvedValue(withOptions({ activityMergeTime: 30 }));
    renderWithProviders(<AniListProfileSection />);
    fireEvent.change(await field(), { target: { value: "10080" } });
    fireEvent.blur(await field());
    await waitFor(() => expect(update).toHaveBeenCalledWith({ activityMergeTime: 10080 }));
  });
});
