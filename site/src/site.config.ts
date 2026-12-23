/**
 * Every external address, in one place. Nothing else in the site carries a
 * URL literal, so a moved repository or a renamed template is one edit here
 * and `verify-dist.mjs` can check the rendered page against this list.
 */
export const SITE_URL = "https://suzora.github.io/Karasu/";

export const REPO = "https://github.com/Suzora/Karasu";

/** Suzora, who publishes Karasu; its GitHub organisation is the one address it has. */
export const SUZORA_URL = "https://github.com/Suzora";

export const LINKS = {
  repo: REPO,
  releases: `${REPO}/releases`,
  /** GitHub's alias for the newest non-prerelease — the Stable channel. */
  latest: `${REPO}/releases/latest`,
  /** The rolling per-commit build — the Nightly channel. */
  nightly: `${REPO}/releases/tag/latest`,
  issues: `${REPO}/issues`,
  bugReport: `${REPO}/issues/new?template=bug_report.yml`,
  featureRequest: `${REPO}/issues/new?template=feature_request.yml`,
  contributing: `${REPO}/blob/main/CONTRIBUTING.md`,
  security: `${REPO}/blob/main/SECURITY.md`,
  codeSigning: `${REPO}/blob/main/CODE_SIGNING.md`,
  privacy: `${REPO}/blob/main/PRIVACY.md`,
  changelog: `${REPO}/blob/main/CHANGELOG.md`,
  license: `${REPO}/blob/main/LICENSE`,
  readme: `${REPO}#readme`,
  /** The README's download table, whose Arch Linux row and note name the three pacman packages. */
  arch: `${REPO}#installation`,
  /** The F-Droid listing, built and signed by F-Droid from the tagged source. */
  fdroid: "https://f-droid.org/packages/dev.kyu.karasu/",
  discord: "https://discord.gg/bcrtEpssMM",
  anilist: "https://anilist.co",
  anilistApi: "https://docs.anilist.co",
  taiga: "https://github.com/erengy/taiga",
} as const;

/** The page's anchors, in order; each id is also its label's key in the catalog's `nav`. */
export const NAV = ["changes", "screenshots", "join", "faq"] as const;

export const META = {
  themeColor: "#0b0d12",
} as const;
