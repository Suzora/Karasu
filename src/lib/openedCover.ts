/** The cover a title was opened by and its route, so the page shows it until its own larger one has loaded. */
let opened: { route: string; src: string } | null = null;

export function rememberOpenedCover(route: string, src: string | null): void {
  opened = src ? { route, src } : null;
}

/** The cover for the route on screen, or null when the page was reached some other way. */
export function openedCover(): string | null {
  return opened && window.location.hash.slice(1) === opened.route ? opened.src : null;
}
