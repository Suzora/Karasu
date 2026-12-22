#!/usr/bin/env node
/**
 * Appends the commits since the marker to CHANGELOG.md's Unreleased section; each `Changelog: [Group:] text|skip` trailer overrules the subject.
 *
 *   node scripts/changelog.mjs           # bring the section up to HEAD
 *   node scripts/changelog.mjs --check   # exit 1 if it would change anything
 *   node scripts/changelog.mjs --dry-run # print what it would add
 *   node scripts/changelog.mjs --marker-head # point the marker at HEAD when nothing in the history wrote it
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { addEntries, changelogTrailers, findSection, MARKER, resolveSince, UNRELEASED } from "./changelog-section.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "CHANGELOG.md");

/** Separators for `git log --format`, written as escapes: a raw control byte here breaks every later exact-match edit. */
const FS = "\u0001";
const RS = "\u0002";

/** The places `bump-version.mjs` writes; a commit touching only these describes no change to anyone using the app. */
const VERSION_FILES = new Set([
  "package.json",
  "package-lock.json",
  "src-tauri/Cargo.toml",
  "src-tauri/Cargo.lock",
  "src-tauri/tauri.conf.json",
  "src-tauri/src/commands/update.rs",
]);

/** Paths whose change is real work but not work a user of the app can see. */
const INTERNAL_ONLY =
  /^(\.github\/|\.githooks\/|\.claude\/|scripts\/|site\/|docs?\/|CLAUDE\.md|DESIGN\.md|ROADMAP\.md|CONTRIBUTING\.md|CHANGELOG\.md|README\.md|SECURITY\.md|THIRD-PARTY-NOTICES\.md|\.gitignore|_typos\.toml|taplo\.toml|lychee\.toml|knip\.json|\.oxlintrc\.json)/;

const GROUPS = ["Added", "Changed", "Fixed", "Removed", "Security"];

/** The group of a subject with no trailer; a shy heuristic that defaults to `Changed` rather than learning more words. */
function guessGroup(subject) {
  const s = subject.toLowerCase();
  if (/^(add|introduce|teach|give|offer|bring)\b/.test(s)) return "Added";
  if (/^(remove|delete|drop|stop)\b/.test(s)) return "Removed";
  if (/\b(fix|repair|no longer|correct)\b/.test(s)) return "Fixed";
  return "Changed";
}

const git = (...args) =>
  execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

/** The line a `Changelog:` trailer asks for; without a group it is listed under Changed. */
function fromTrailer(trailer) {
  const m = trailer.match(/^(Added|Changed|Fixed|Removed|Security)\s*:\s*(.+)$/i);
  if (!m) return { group: "Changed", text: trailer };
  return { group: GROUPS.find((g) => g.toLowerCase() === m[1].toLowerCase()), text: m[2].trim() };
}

/** No trailer: the subject, but only for a commit that changed something a user of the app could notice. */
function fromSubject(sha, subject) {
  const files = git("show", "--name-only", "--format=", sha)
    .split("\n")
    .map((f) => f.trim())
    .filter(Boolean);
  const meaningful = files.filter((f) => !VERSION_FILES.has(f));
  if (meaningful.every((f) => INTERNAL_ONLY.test(f))) return [];
  // A squash merge's subject carries its PR number, which means nothing to a reader of the changelog.
  const text = subject.replace(/\s*\(#\d+\)\s*$/, "").trim();
  return [{ group: guessGroup(text), text }];
}

/** The entries of the commits worth mentioning, oldest first. */
function collect(since) {
  const raw = git(
    "log",
    "--no-merges",
    "--reverse",
    `--format=%H${FS}%s${FS}%b${RS}`,
    `${since}..HEAD`,
  );
  const out = [];
  for (const block of raw.split(RS)) {
    if (!block.trim()) continue;
    const [sha, subject, body = ""] = block.replace(/^\n/, "").split(FS);
    if (!sha || !subject) continue;

    const trailers = changelogTrailers(body);
    const lines = trailers.length ? trailers.filter((t) => !/^skip$/i.test(t)).map(fromTrailer) : fromSubject(sha, subject);
    for (let { group, text } of lines) {
      if (!text) continue;
      if (!/[.!?]$/.test(text)) text += ".";
      out.push({ sha: sha.slice(0, 7), group, text });
    }
  }
  return out;
}

const args = new Set(process.argv.slice(2));
const file = readFileSync(FILE, "utf8");

/** `--marker-head` moves the marker to HEAD, for a marker that names nothing this history can resolve. */
if (args.has("--marker-head")) {
  const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  const current = file.match(MARKER)?.[1];
  if (!current) {
    console.error("changelog: no marker to move — is the Unreleased section missing one?");
    process.exit(1);
  }
  if (current === head) {
    console.log(`changelog: marker already at ${head}`);
    process.exit(0);
  }
  writeFileSync(FILE, file.replace(MARKER, `<!-- generated-through: ${head} -->`));
  console.log(`changelog: marker moved from ${current} to ${head}`);
  process.exit(0);
}

const bounds = findSection(file);
if (!bounds) {
  console.error(`changelog: no '${UNRELEASED}' heading in CHANGELOG.md`);
  process.exit(1);
}
const section = file.slice(bounds.start, bounds.end);

const marker = section.match(MARKER)?.[1];
if (!marker) {
  console.error(
    "changelog: no '<!-- generated-through: <sha> -->' marker in the Unreleased\n" +
      "  section. Add one naming the last commit already described, so the first\n" +
      "  run appends rather than re-listing the whole history.",
  );
  process.exit(1);
}

const quiet = (...a) => {
  try {
    return execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};
// An amend or a squash erases the commit the marker names, and the commit that wrote the marker describes itself.
const since = resolveSince(marker, {
  isAncestor: (sha) => quiet("merge-base", "--is-ancestor", sha, "HEAD") !== null,
  introducedBy: (sha) => quiet("log", "-1", "--format=%h", `-Sgenerated-through: ${sha} `, "--", "CHANGELOG.md") || null,
});
if (!since) {
  console.error(
    `changelog: the marker names ${marker}, which is not in this history, and no commit\n` +
      "  here wrote that marker. Point it at a commit whose changes are already\n" +
      "  described: node scripts/changelog.mjs --marker-head",
  );
  process.exit(1);
}

const head = git("rev-parse", "HEAD").trim().slice(0, 7);
const entries = collect(since);

if (args.has("--dry-run")) {
  if (entries.length === 0) console.log("changelog: nothing new");
  for (const e of entries) console.log(`  ${e.group.padEnd(8)} ${e.text}  (${e.sha})`);
  process.exit(0);
}

if (args.has("--check")) {
  if (entries.length > 0) {
    console.error(
      `changelog: ${entries.length} commit(s) since ${since} are not described.\n` +
        "  Run: node scripts/changelog.mjs",
    );
    process.exit(1);
  }
  console.log("changelog: up to date");
  process.exit(0);
}

if (entries.length === 0) {
  // The marker moves only when something is added, which keeps a no-op run a true no-op.
  console.log("changelog: already up to date");
  process.exit(0);
}

writeFileSync(FILE, addEntries(file, entries, head));
console.log(
  `changelog: added ${entries.length} entr${entries.length === 1 ? "y" : "ies"}, through ${head}`,
);
