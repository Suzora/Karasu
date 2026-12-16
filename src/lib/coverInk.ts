/** The pictures already drawn this session; one of them comes back as it was instead of soaking in again. */
const drawn = new Set<string>();

/** Whether a picture has been on screen before, or there is none to wait for, so nothing replays its arrival. */
export const isDrawn = (src: string | null | undefined): boolean => !src || drawn.has(src);

export function markDrawn(src: string | null | undefined): void {
  if (src) drawn.add(src);
}

/** Starts over, for tests. */
export const forgetDrawn = (): void => drawn.clear();
