import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePlatform } from "@/stores/platform";
import { renderWithProviders } from "@/test/render";

// The real setup module wires i18next to React, which the mocked `react-i18next` cannot serve.
vi.mock("@/i18n", () => ({ restoreLanguage: vi.fn() }));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/tauri", async (orig) => {
  const real = await orig<typeof import("@/api/tauri")>();
  return {
    ...real,
    commands: { ...real.commands, getBackupSettings: () => Promise.resolve({ enabled: true, keep: 7, dir: "/data/backups" }) },
  };
});

import { BackupSection } from "./Backup";

afterEach(() => usePlatform.setState({ info: null }));

function mount(os: string) {
  usePlatform.setState({ info: { os, appImage: false, flatpak: false, storeUpdates: false, viewTransitions: false } });
  return renderWithProviders(<BackupSection />);
}

describe("the backup card", () => {
  it("opens the folder on a desktop", async () => {
    mount("linux");
    expect(await screen.findByText("settings.backupOpenButton")).toBeInTheDocument();
  });

  it("offers no folder on Android, where no app can open it, and keeps the rest", async () => {
    mount("android");
    expect(await screen.findByText("restore.openButton")).toBeInTheDocument();
    expect(screen.getByText("settings.backupKeep")).toBeInTheDocument();
    expect(screen.queryByText("settings.backupOpenButton")).not.toBeInTheDocument();
  });
});
