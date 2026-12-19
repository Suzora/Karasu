/** What AniList noted on the day an episode aired. */
export interface EpisodeTrend {
  episode: number | null;
  averageScore: number | null;
}

/** The title's mean at each episode, oldest first, from AniList's newest-first rows. */
export function scoreTrend(rows: readonly EpisodeTrend[]): { label: string; value: number }[] {
  const byEpisode = new Map<number, number>();
  for (const { episode, averageScore } of rows) {
    if (episode === null || !averageScore || byEpisode.has(episode)) continue;
    byEpisode.set(episode, averageScore);
  }
  return [...byEpisode].sort(([a], [b]) => a - b).map(([episode, value]) => ({ label: String(episode), value }));
}

/** Whole tens around the curve, at least ten points apart: a mean moves by a few points and would look flat from zero. */
export function scoreDomain(values: readonly number[]): [number, number] {
  const low = Math.floor(Math.min(...values) / 10) * 10;
  const high = Math.ceil(Math.max(...values) / 10) * 10;
  if (high > low) return [low, high];
  return low >= 10 ? [low - 10, high] : [low, high + 10];
}
