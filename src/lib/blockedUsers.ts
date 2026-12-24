/** Which rows a blocked person wrote or caused; AniList is never asked, since its API cannot block for a client. */

/** The rows left once the blocked people's are taken out; a row nobody can be named for stays. */
export function withoutBlocked<T>(
  rows: readonly T[],
  blocked: ReadonlySet<number>,
  whose: (row: T) => number | null | undefined,
): T[] {
  return rows.filter((row) => !isBlockedUser(whose(row), blocked));
}

export function isBlockedUser(id: number | null | undefined, blocked: ReadonlySet<number>): boolean {
  return id != null && blocked.has(id);
}

/** AniList's unread count less the blocked people's share; `newest` says whose the newest rows are, unread ones first. */
export function unreadWithoutBlocked(
  unread: number,
  newest: readonly (number | null | undefined)[],
  blocked: ReadonlySet<number>,
): number {
  return unread - newest.slice(0, unread).filter((id) => isBlockedUser(id, blocked)).length;
}
