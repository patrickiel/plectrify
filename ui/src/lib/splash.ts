/**
 * Plays and takes down the start-up splash screen that index.html puts up.
 *
 * index.html puts up only the backdrop: the animation is started here, by
 * `playSplash`, once the bundle has run, and main.ts mounts the app when it
 * has played. Both halves of that order are measured, not tidiness: in the
 * Linux web view, evaluating the bundle held the page's main thread for two
 * stalls of about 200 ms in its first 650 ms, and mounting the app and its
 * first engine round trips dropped frames for a second after that — the
 * opening strike of the animation, where it moves most, played at 15–20 fps.
 * With the main thread left alone it plays at 60 (Assets/Splashscreen/README.md).
 *
 * The splash comes down when its animation has played through and the app is
 * ready, whichever is later: a slow start holds the final frame. The page
 * passes the "ready" half by calling `dismissSplash` once the stored settings
 * have arrived. With no splash on the page (a reload, a DAW, a test) both
 * functions do nothing.
 */

/** How long the fade-out takes; index.html's transition says the same. */
const FADE_MS = 280;
/** If the picture has not even started by the time the app is ready, give it
    this long before giving up on it, rather than holding a blank screen. */
const LOAD_GRACE_MS = 1500;

/**
 * Starts the animation and resolves once it has played, so the app can mount
 * behind a finished picture. Resolves at once with no splash on the page, and
 * without waiting further if the picture fails or has not loaded within
 * `LOAD_GRACE_MS`: the splash is never a reason for the app not to start.
 */
export function playSplash(doc: Document = document): Promise<void> {
  const splash = doc.getElementById('splash');
  const img = splash?.querySelector('img');
  const src = splash?.dataset.src;
  if (!splash || !img || !src) return Promise.resolve();
  return new Promise((resolve) => {
    const grace = setTimeout(resolve, LOAD_GRACE_MS);
    img.onload = () => {
      clearTimeout(grace);
      // The animation's clock starts when its first frame can be drawn.
      splash.dataset.shownAt = String(performance.now());
      img.style.opacity = '1';
      // A still (reduced motion) has no frames to drop: mount right away.
      if (splash.dataset.still) resolve();
      else setTimeout(resolve, Number(splash.dataset.duration ?? 0));
    };
    img.onerror = () => {
      clearTimeout(grace);
      splash.dataset.failed = '1';
      resolve();
    };
    img.src = src;
  });
}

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
