const POLL_MS = 100;
/** After this, the tour goes on with whatever there is. */
const PATIENCE_MS = 6_000;

/** checkVisibility is missing in Safari before 17.4. */
const isVisible = (element: Element) =>
  element.checkVisibility?.() ?? element.getClientRects().length > 0;

/** The menus of a phone and of a computer share anchors: only one is in sight. */
export function findAnchor(anchor: string): Element | undefined {
  return [...document.querySelectorAll(`[data-tour="${anchor}"]`)].find(isVisible);
}

const pageTitle = () => [...document.querySelectorAll("main h1")].find(isVisible);

export const findTitle = () => pageTitle() ?? document.body;

/** Loading, or behind a panel that opened by itself. */
const isBusy = () =>
  !pageTitle() ||
  [...document.querySelectorAll('main [aria-busy="true"], main .animate-pulse, [aria-modal="true"]')]
    .some(isVisible);

/** Resolves when the page has settled. Rejects when it is no longer wanted. */
export function pageSettled(signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + PATIENCE_MS;
  return new Promise((resolve, reject) => {
    const look = () => {
      if (signal.aborted) reject(signal.reason);
      else if (!isBusy() || Date.now() > deadline) resolve();
      else setTimeout(look, POLL_MS);
    };
    look();
  });
}
