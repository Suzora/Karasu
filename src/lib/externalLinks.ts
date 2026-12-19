import type { ExternalLink } from "@/api/queries";

export type LinkKind = "streaming" | "info" | "social";
const ORDER: LinkKind[] = ["streaming", "info", "social"];

/** A kind AniList may add later counts as an official page, so its links are never lost. */
const kindOf = (type: string | null): LinkKind => (type === "STREAMING" ? "streaming" : type === "SOCIAL" ? "social" : "info");

/** A title's links by kind, without the switched-off ones and without empty groups. */
export function groupLinks(links: readonly ExternalLink[]): { kind: LinkKind; links: ExternalLink[] }[] {
  const live = links.filter((l) => l.isDisabled !== true);
  return ORDER.map((kind) => ({ kind, links: live.filter((l) => kindOf(l.type) === kind) })).filter((g) => g.links.length > 0);
}
