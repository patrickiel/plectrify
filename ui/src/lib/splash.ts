/**
 * Takes down the start-up splash screen that index.html puts up.
 *
 * The splash comes down when its animation has played through and the app is
 * ready, whichever is later: a fast start still shows the whole animation,
 * and a slow one holds its final frame (Assets/Splashscreen/README.md). The
 * page passes the "ready" half by calling this once the stored settings have
 * arrived. With no splash on the page (a reload, a DAW, a test) it does
 * nothing.
 */

/** How long the fade-out takes; index.html's transition says the same. */
const FADE_MS = 280;
/** If the picture has not even started by the time the app is ready, give it
    this long before giving up on it, rather than holding a blank screen. */
const LOAD_GRACE_MS = 1500;

export function dismissSplash(doc: Document = document): void {
  const splash = doc.getElementById('splash');
  if (!splash || splash.dataset.leaving) return;
  splash.dataset.leaving = '1';
  const readyAt = performance.now();

  const remove = () => {
    splash.style.opacity = '0';
    setTimeout(() => splash.remove(), FADE_MS);
  };
  const wait = () => {
    if (splash.dataset.failed) return remove();
    const shownAt = Number(splash.dataset.shownAt);
    if (!shownAt) {
      if (performance.now() - readyAt > LOAD_GRACE_MS) return remove();
      setTimeout(wait, 50);
      return;
    }
    const left = shownAt + Number(splash.dataset.duration ?? 0) - performance.now();
    if (left > 0) setTimeout(remove, left);
    else remove();
  };
  wait();
}
