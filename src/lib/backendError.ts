import { isOffline } from "@/lib/apiError";

/** Maps a backend error code to a literal `t()` per branch so `i18nKeys.test.ts` sees it; unknown text falls through. */
export function backendErrorText(
  error: unknown,
  t: (k: string, o?: Record<string, unknown>) => string,
): string {
  // A lost connection carries reqwest's own English after the prefix, which no reader needs.
  if (isOffline(error)) return t("common.offlineError");
  const text = error instanceof Error ? error.message : String(error);
  switch (text.trim()) {
    case "jellyfin.signedOut":
      return t("settings.jfErrSignedOut");
    case "jellyfin.noToken":
      return t("settings.jfErrNoToken");
    case "jellyfin.noUserId":
      return t("settings.jfErrNoUserId");
    case "jellyfin.badCredentials":
      return t("settings.jfErrBadCredentials");
    case "jellyfin.badUrl":
      return t("settings.jfErrBadUrl");
    case "jellyfin.notJellyfin":
      return t("settings.jfErrNotJellyfin");
    case "jellyfin.externalOtherServer":
      return t("settings.jfErrExternalOtherServer");
    case "jellyfin.mainOtherServer":
      return t("settings.jfErrMainOtherServer");
    case "jellyfin.externalUnknownServer":
      return t("settings.jfErrExternalUnknownServer");
    case "backup.unreadable":
      return t("restore.errUnreadable");
    case "backup.newer":
      return t("restore.errNewer");
    case "backup.otherAccount":
      return t("restore.errOtherAccount");
    case "autostart.everyUser":
      return t("settings.autostartEveryUser");
    case "hotkey.invalid":
      return t("settings.hotkeyErrInvalid");
    case "hotkey.unsupported":
      return t("settings.hotkeyErrUnsupported");
    case "hotkey.refused":
      return t("settings.hotkeyErrRefused");
    case "queue.busy":
      return t("receipt.syncBusy");
    case "account.changed":
      return t("auth.accountChanged");
    case "anilist.rateLimited":
      return t("common.rateLimited");
    case "anilist.signInUnreadable":
      return t("auth.signInUnreadable");
    case "portable.signInUnreadable":
      return t("settings.portableSignInUnreadable");
    // `shell/SessionExpired` is the real answer, but the code still reaches toasts and inline errors it does not cover.
    case "anilist.tokenRejected":
      return t("auth.tokenRejected");
    default:
      return text;
  }
}
