import type { AppNotification } from "@/api/anilist";
import type { NotifSubject, SiteNotifRow } from "./siteNotifications";

/** One bell stream with its bursts grouped; presentation only, nothing persists, and a group may grow on "Load more". */

export interface UnifiedNotif {
  /** `local:<id>` | `site:<id>` — stable across recomputes, safe as a React key. */
  key: string;
  source: "local" | "site";
  /** `AppNotification.kind` or `SiteNotifKind`, verbatim. */
  kind: string;
  atMs: number;
  unread: boolean;
  actorId: number | null;
  mediaId: number | null;
  activityId: number | null;
  /** Exactly one of these is set; the renderer keeps per-source markup. */
  local?: AppNotification;
  site?: SiteNotifRow;
}

export type GroupLabel =
  | { kind: "likes"; name: string; n: number }
  | { kind: "replyLikes"; name: string; n: number }
  | { kind: "replies"; name: string; n: number }
  | { kind: "airing"; title: string; n: number };

export interface NotifGroup {
  key: string;
  /** Newest first, like the stream they came from. */
  items: UnifiedNotif[];
  /** The newest member's time. */
  atMs: number;
  /** Any member unread. */
  unread: boolean;
  /** null → render `items[0]` as an ordinary row. */
  label: GroupLabel | null;
}

/** Which side of the stream a surface shows: everything, Karasu's own notices, or AniList's. */
export type NotifSource = "all" | "karasu" | "anilist";

/** Two days: an evening's like-spree groups, a months-later like does not. */
const WINDOW_MS = 48 * 60 * 60 * 1000;

export function unify(
  local: AppNotification[],
  site: SiteNotifRow[],
  siteUnseen: number,
): UnifiedNotif[] {
  const out: UnifiedNotif[] = [];
  for (const n of local) {
    out.push({
      key: `local:${n.id}`,
      source: "local",
      kind: n.kind,
      atMs: n.createdMs,
      unread: !n.read,
      actorId: null,
      mediaId: n.mediaId,
      activityId: null,
      local: n,
    });
  }
  site.forEach((r, i) => {
    out.push({
      key: `site:${r.id}`,
      source: "site",
      kind: r.kind,
      // AniList speaks unix seconds, the local table milliseconds.
      atMs: r.createdAt * 1000,
      unread: i < siteUnseen,
      actorId: r.userId,
      mediaId: r.mediaId,
      activityId: r.activityId,
      site: r,
    });
  });
  return out.sort((a, b) => b.atMs - a.atMs);
}

/** The identity a run collapses on, or null for a row that stands alone. */
function groupKey(n: UnifiedNotif): string | null {
  if (n.source === "site" && n.actorId != null) {
    if (n.kind === "ACTIVITY_LIKE") return `ACTIVITY_LIKE:u${n.actorId}`;
    if (n.kind === "ACTIVITY_REPLY_LIKE") return `ACTIVITY_REPLY_LIKE:u${n.actorId}`;
    if (n.kind === "ACTIVITY_REPLY") return `ACTIVITY_REPLY:u${n.actorId}`;
  }
  // The one cross-source key, on purpose; it leans on `alerts/airing.rs` writing no local row AniList already covers.
  const airing =
    (n.source === "site" && n.kind === "AIRING") ||
    (n.source === "local" && n.kind === "airing");
  if (airing && n.mediaId != null) return `AIRING:m${n.mediaId}`;
  return null;
}

/** Likes are counted by distinct activity, so liking one post twice is one. */
function distinctCount(items: UnifiedNotif[]): number {
  const ids = new Set<number>();
  for (const n of items) if (n.activityId != null) ids.add(n.activityId);
  return ids.size > 0 ? ids.size : items.length;
}

function labelFor(items: UnifiedNotif[]): GroupLabel | null {
  if (items.length < 2) return null;
  const first = items[0];
  const name = first.site?.actorName ?? "—";
  switch (first.kind) {
    case "ACTIVITY_LIKE":
      return { kind: "likes", name, n: distinctCount(items) };
    case "ACTIVITY_REPLY_LIKE":
      return { kind: "replyLikes", name, n: distinctCount(items) };
    case "ACTIVITY_REPLY":
      return { kind: "replies", name, n: distinctCount(items) };
    default: {
      const title = first.site?.title ?? first.local?.title ?? "—";
      return { kind: "airing", title, n: items.length };
    }
  }
}

/** Groups `items` (newest first, as `unify` returns them) into one open bucket per key that seals past the window. */
export function buildGroups(items: UnifiedNotif[]): NotifGroup[] {
  const buckets: { key: string | null; items: UnifiedNotif[] }[] = [];
  const open = new Map<string, { items: UnifiedNotif[]; newestAtMs: number }>();
  for (const n of items) {
    const k = groupKey(n);
    if (k === null) {
      buckets.push({ key: null, items: [n] });
      continue;
    }
    const bucket = open.get(k);
    if (bucket && bucket.newestAtMs - n.atMs <= WINDOW_MS) {
      bucket.items.push(n);
      continue;
    }
    const fresh = { key: k, items: [n] };
    buckets.push(fresh);
    open.set(k, { items: fresh.items, newestAtMs: n.atMs });
  }
  return buckets.map((b) => ({
    // The newest member's key keeps the group's identity stable as older members join from a later page.
    key: b.key ? `${b.key}@${b.items[0].key}` : b.items[0].key,
    items: b.items,
    atMs: b.items[0].atMs,
    unread: b.items.some((n) => n.unread),
    label: labelFor(b.items),
  }));
}

/** A group's newest distinct subjects, and how many more its verb counts, so a hidden or deleted one still adds up. */
export function groupSubjects(group: NotifGroup, max = 3): { subjects: NotifSubject[]; more: number } {
  if (!group.label || group.label.kind === "airing") return { subjects: [], more: 0 };
  const seen = new Set<number>();
  const subjects: NotifSubject[] = [];
  for (const n of group.items) {
    if (n.activityId != null && seen.has(n.activityId)) continue;
    const subject = n.site?.subject;
    if (!subject) continue;
    // An id is spent only by a row that names it, so an older page can supply a subject a newer page's request lost.
    if (n.activityId != null) seen.add(n.activityId);
    if (subjects.length < max) subjects.push(subject);
  }
  return { subjects, more: Math.max(0, group.label.n - subjects.length) };
}

/** The groups split at the viewer's local midnight, order kept; a section with nothing in it is left out. */
export function sectionByDay(
  groups: NotifGroup[],
  nowMs: number,
): { day: "today" | "earlier"; groups: NotifGroup[] }[] {
  const midnight = new Date(nowMs);
  midnight.setHours(0, 0, 0, 0);
  const cut = midnight.getTime();
  const sections: { day: "today" | "earlier"; groups: NotifGroup[] }[] = [
    { day: "today", groups: groups.filter((g) => g.atMs >= cut) },
    { day: "earlier", groups: groups.filter((g) => g.atMs < cut) },
  ];
  return sections.filter((s) => s.groups.length > 0);
}

/** The notifications page's filter by kind; presentation only, over what is already loaded. */
export type NotifKind = "all" | "episodes" | "likes" | "replies" | "follows" | "forum" | "notices";
export const NOTIF_KINDS: NotifKind[] = ["all", "episodes", "likes", "replies", "follows", "forum", "notices"];

/** Which kind a row counts as; Karasu's own notices and AniList's media-data notices share the last one. */
export function notifKind(n: Pick<UnifiedNotif, "source" | "kind">): Exclude<NotifKind, "all"> {
  if (n.kind === "AIRING" || n.kind === "airing") return "episodes";
  if (n.kind === "ACTIVITY_LIKE" || n.kind === "ACTIVITY_REPLY_LIKE") return "likes";
  if (n.kind === "ACTIVITY_REPLY" || n.kind === "ACTIVITY_REPLY_SUBSCRIBED" || n.kind === "ACTIVITY_MENTION") return "replies";
  if (n.kind === "FOLLOWING" || n.kind === "FOLLOW_REQUEST" || n.kind === "FOLLOW_REQUEST_ACCEPTED") return "follows";
  if (n.kind.startsWith("THREAD_")) return "forum";
  return "notices";
}
