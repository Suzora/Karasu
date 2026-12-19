/** What AniList noted on the day an episode aired. */
export interface EpisodeTrend {
  episode: number | null;
  averageScore: number | null;
  /** How many had the title on Watching that day. */
  inProgress: number | null;
}

/** One figure per episode, oldest first, from AniList's newest-first rows; the newest reading of an episode wins. */
function perEpisode(rows: readonly EpisodeTrend[], figure: "averageScore" | "inProgress"): { label: string; value: number }[] {
  const byEpisode = new Map<number, number>();
  for (const row of rows) {
    const value = row[figure];
    if (row.episode === null || !value || byEpisode.has(row.episode)) continue;
    byEpisode.set(row.episode, value);
  }
  return [...byEpisode].sort(([a], [b]) => a - b).map(([episode, value]) => ({ label: String(episode), value }));
}

/** The title's mean at each episode. */
export const scoreTrend = (rows: readonly EpisodeTrend[]) => perEpisode(rows, "averageScore");

/** How many were watching at each episode; it can rise, since people join while a title runs. */
export const viewerTrend = (rows: readonly EpisodeTrend[]) => perEpisode(rows, "inProgress");

/** Whole tens around the curve, at least ten points apart: a mean moves by a few points and would look flat from zero. */
export function scoreDomain(values: readonly number[]): [number, number] {
  const low = Math.floor(Math.min(...values) / 10) * 10;
  const high = Math.ceil(Math.max(...values) / 10) * 10;
  if (high > low) return [low, high];
  return low >= 10 ? [low - 10, high] : [low, high + 10];
}
