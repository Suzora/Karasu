import type { MediaListStatus } from "@/api/types";

/** What the title's page needs of a thread. */
export interface TitleThread {
  id: number;
  title: string | null;
  replyCount: number | null;
  repliedAt: number | null;
  createdAt: number | null;
  isLocked: boolean | null;
  /** Who opened it, which decides whether a blocked person's thread is listed. */
  user?: { id: number } | null;
}

/** The episodes or chapters a discussion is about, both ends included. */
export interface Span {
  from: number;
  to: number;
}

export interface SpanThread {
  thread: TitleThread;
  span: Span;
}

export interface TitleForum {
  /** Discussions past the viewer's progress, newest first; they may spoil. */
  ahead: SpanThread[];
  seen: SpanThread[];
  /** Everything that is not an episode's discussion, in AniList's order. */
  general: TitleThread[];
}

const DISCUSSION = /\b(?:episodes?|chapters?)\s+(\d+)(?:\s*[-\u2013&]\s*(\d+))?\s+discussion[\s.]*$/i;

/** The span in a title worded as AniList's own discussions are; any other thread has none. */
export function spanOf(title: string | null): Span | null {
  const match = DISCUSSION.exec(title ?? "");
  if (!match) return null;
  const from = Number(match[1]);
  return { from, to: Math.max(from, Number(match[2] ?? from)) };
}

/** How far the viewer has seen the title; a rewatch counts as seen whole, since its progress starts over. */
export function seenUpTo(entry: { status: MediaListStatus; progress: number } | null | undefined): number {
  if (!entry) return 0;
  return entry.status === "COMPLETED" || entry.status === "REPEATING" ? Infinity : entry.progress;
}

/** A title's threads by episode, with what the viewer has not seen kept apart from what they have. */
export function titleForum(threads: readonly TitleThread[], seen: number): TitleForum {
  const unique = [...new Map(threads.map((thread) => [thread.id, thread])).values()];
  const bySpan = new Map<string, SpanThread>();
  for (const thread of unique) {
    const span = spanOf(thread.title);
    if (!span) continue;
    const key = `${span.from}-${span.to}`;
    const held = bySpan.get(key);
    if (!held || (thread.replyCount ?? 0) > (held.thread.replyCount ?? 0)) bySpan.set(key, { thread, span });
  }
  const discussions = [...bySpan.values()].sort((a, b) => b.span.to - a.span.to || b.span.from - a.span.from);
  const shown = new Set(discussions.map((d) => d.thread.id));
  return {
    ahead: discussions.filter((d) => d.span.to > seen),
    seen: discussions.filter((d) => d.span.to <= seen),
    general: unique.filter((thread) => !shown.has(thread.id)),
  };
}
