import { describe, expect, it } from "vitest";
import { de } from "../i18n/de";
import { en } from "../i18n/en";
import { backendErrorText } from "./backendError";

/** Stands in for i18next: returns the key so the mapping is what is asserted. */
const t = (k: string) => `T:${k}`;

describe("backendErrorText", () => {
  it("translates every code the backend can return", () => {
    expect(backendErrorText("jellyfin.signedOut", t)).toBe("T:settings.jfErrSignedOut");
    expect(backendErrorText("jellyfin.noToken", t)).toBe("T:settings.jfErrNoToken");
    expect(backendErrorText("jellyfin.noUserId", t)).toBe("T:settings.jfErrNoUserId");
    expect(backendErrorText(new Error("jellyfin.badCredentials"), t)).toBe(
      "T:settings.jfErrBadCredentials",
    );
    expect(backendErrorText("jellyfin.badUrl", t)).toBe("T:settings.jfErrBadUrl");
    // The address answered, but with a web page or another service.
    expect(backendErrorText("jellyfin.notJellyfin", t)).toBe("T:settings.jfErrNotJellyfin");
    // The external address: a different server behind it, or one whose identity the app has not learned.
    expect(backendErrorText("jellyfin.externalOtherServer", t)).toBe(
      "T:settings.jfErrExternalOtherServer",
    );
    expect(backendErrorText("jellyfin.externalUnknownServer", t)).toBe(
      "T:settings.jfErrExternalUnknownServer",
    );
    // The main address: a different server than the sign-in belongs to, which the token must not follow.
    expect(backendErrorText("jellyfin.mainOtherServer", t)).toBe("T:settings.jfErrMainOtherServer");
    // A bulk edit refused because a drain holds the queue lock cannot be queued itself, so it says why.
    expect(backendErrorText("queue.busy", t)).toBe("T:receipt.syncBusy");
    expect(backendErrorText("autostart.everyUser", t)).toBe("T:settings.autostartEveryUser");
    expect(backendErrorText("hotkey.invalid", t)).toBe("T:settings.hotkeyErrInvalid");
    expect(backendErrorText("hotkey.unsupported", t)).toBe("T:settings.hotkeyErrUnsupported");
    expect(backendErrorText("hotkey.refused", t)).toBe("T:settings.hotkeyErrRefused");
    // AniList's own wording is "Invalid token": English and not actionable, so it gets a translation.
    expect(backendErrorText("anilist.tokenRejected", t)).toBe("T:auth.tokenRejected");
    expect(backendErrorText("anilist.signInUnreadable", t)).toBe("T:auth.signInUnreadable");
    expect(backendErrorText("portable.signInUnreadable", t)).toBe("T:settings.portableSignInUnreadable");
    // Throttled or unreachable: said in the reader's language, and never as a promise that Karasu retries by itself.
    expect(backendErrorText("anilist.rateLimited", t)).toBe("T:common.rateLimited");
    expect(backendErrorText(new Error("Network error: error sending request for url (https://graphql.anilist.co/)"), t)).toBe(
      "T:common.offlineError",
    );
  });

  /** Proves transport detail and an untranslated code degrade to the raw sentence, never an empty box. */
  it("passes anything else through unchanged", () => {
    const raw = "Could not reach the server: dns error";
    expect(backendErrorText(raw, t)).toBe(raw);
    expect(backendErrorText(new Error("Sign-in failed: HTTP 502"), t)).toBe(
      "Sign-in failed: HTTP 502",
    );
    expect(backendErrorText("jellyfin.somethingNew", t)).toBe("jellyfin.somethingNew");
  });

  /** A running Karasu takes over a second start, so an elevated one only opens once the first has quit. */
  it("says to quit before starting as administrator, and to turn autostart off there", () => {
    expect(en.settings.autostartEveryUser).toMatch(/Quit .*tray menu.*start it as administrator.*turn this off there/);
    expect(de.settings.autostartEveryUser).toMatch(/Beende .*Tray-Menü.*Administrator.*schalte es dort aus/);
  });
});
