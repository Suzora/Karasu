#!/usr/bin/env node
// Closes the open issues a Stable release's notes link, each with a comment naming the release.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Issue numbers the notes link in `repo`, first mention first, each once. */
export function releasedIssues(notes, repo) {
  const escaped = repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const link = new RegExp(`https://github\\.com/${escaped}/issues/(\\d+)\\b`, "g");
  const seen = [];
  for (const match of notes.matchAll(link)) {
    const number = Number(match[1]);
    if (!seen.includes(number)) seen.push(number);
  }
  return seen;
}

/** The comment left on each issue the release closes. */
export function closingComment(tag, repo) {
  return `Released in Karasu ${tag.replace(/^v/, "")}: https://github.com/${repo}/releases/tag/${tag}`;
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8" }).trim();
}

function main() {
  const [notesFile, tag] = process.argv.slice(2);
  const repo = process.env.GITHUB_REPOSITORY;
  if (!notesFile || !tag || !repo) throw new Error("usage: released-issues.mjs <notes.md> <tag>, with GITHUB_REPOSITORY set");
  const failed = [];
  for (const number of releasedIssues(readFileSync(notesFile, "utf8"), repo)) {
    try {
      const state = gh(["issue", "view", String(number), "--repo", repo, "--json", "state", "--jq", ".state"]);
      if (state !== "OPEN") continue;
      gh(["issue", "close", String(number), "--repo", repo, "--reason", "completed", "--comment", closingComment(tag, repo)]);
      process.stdout.write(`closed #${number}\n`);
    } catch {
      failed.push(number);
    }
  }
  if (failed.length) throw new Error(`could not close: ${failed.map((n) => `#${n}`).join(", ")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
