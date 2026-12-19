/** Whether a tag gives something away: AniList marks it on this one title, or for every title that carries it. */
export function isSpoilerTag(tag: { isMediaSpoiler: boolean | null; isGeneralSpoiler: boolean | null }): boolean {
  return tag.isMediaSpoiler === true || tag.isGeneralSpoiler === true;
}
