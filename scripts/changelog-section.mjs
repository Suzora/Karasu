// The edits to CHANGELOG.md's Unreleased section, apart from git so `src/lib/changelog.test.ts` can drive them.

export const MARKER = /<!-- generated-through: ([0-9a-f]{7,40}) -->/;
export const UNRELEASED = "## Unreleased";

/** The Unreleased section, from its heading to the next `## ` heading or the end; null without one. */
export function findSection(file) {
  const lead = `${UNRELEASED}\n`;
  const at = file.startsWith(lead) ? 0 : file.indexOf(`\n${lead}`);
  if (at === -1) return null;
  const start = at === 0 ? 0 : at + 1;
  const after = file.indexOf("\n## ", start + 1);
  return { start, end: after === -1 ? file.length : after + 1 };
}

/** Inserts each entry at the end of its `### Group` in place; a re-render reflowed and reordered what was already there. */
function insert(section, entries, through) {
  let out = section.replace(MARKER, `<!-- generated-through: ${through} -->`);
  for (const e of entries) {
    const heading = `### ${e.group}`;
    const at = out.indexOf(`${heading}\n`);
    const line = `- ${e.text}`;
    if (at === -1) {
      // A group the section does not have yet goes at the end, which keeps this edit local.
      out = `${out.trimEnd()}\n\n${heading}\n\n${line}\n`;
      continue;
    }
    // The end of this group is the next `### ` heading, or the end.
    const nextHeading = out.indexOf("\n### ", at + 1);
    const cut = nextHeading === -1 ? out.length : nextHeading;
    const body = out.slice(at, cut).trimEnd();
    out = `${out.slice(0, at)}${body}\n${line}\n${out.slice(cut).replace(/^\n+/, "\n")}`;
  }
  return out;
}

/** The file with the entries added, leaving one blank line before a release heading that follows. */
export function addEntries(file, entries, through) {
  const { start, end } = findSection(file);
  const section = insert(file.slice(start, end), entries, through);
  const rest = file.slice(end);
  return file.slice(0, start) + (rest ? `${section.trimEnd()}\n\n` : section) + rest;
}

/** The commit to read on from: the marker's while HEAD descends from it, else the one that wrote that marker line. */
export function resolveSince(marker, { isAncestor, introducedBy }) {
  return isAncestor(marker) ? marker : introducedBy(marker);
}

/** A commit's `Changelog:` trailers, read only from a paragraph of trailers, so quoted release notes cannot supply one. */
export function changelogTrailers(body) {
  for (const paragraph of body.split(/\n[ \t]*\n/)) {
    const lines = paragraph.split("\n").filter((line) => line.trim());
    if (!lines.length || !lines.every((line) => /^[A-Za-z][\w-]*:\s/.test(line) || /^\s+\S/.test(line))) continue;
    const found = [];
    let open = false;
    for (const line of lines) {
      if (/^\s/.test(line)) {
        if (open) found[found.length - 1] += ` ${line.trim()}`;
        continue;
      }
      const value = line.match(/^Changelog:\s*(.+)$/i)?.[1]?.trim();
      open = Boolean(value);
      if (value) found.push(value);
    }
    if (found.length) return found;
  }
  return [];
}
