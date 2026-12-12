import type { Attachment } from 'svelte/attachments';
import type { PictureSize } from '../../lib/engine/pluginThumbnails';

/**
 * The drawer's plugin pictures, kept cheap at any number of plugins.
 *
 * A browser decodes a picture at its own size whatever size it is drawn at, and
 * keeps the decoded copy while the element shows it: measured with 300 plugins,
 * the engine's 600×400 pictures cost about 200 MB once all had been on screen —
 * the same for a 20-pixel chip as for an extra-large tile. Two things bring that
 * down, and they cover each other's gap:
 *
 * - **Drawn size.** Each tile shows a copy scaled to the device pixels its box
 *   covers (UI scale and screen scale included), made once in the background
 *   and kept as a small JPEG blob while the tile exists. Small and medium tiles
 *   shrink to a few kilobytes decoded.
 * - **Distance from view.** A tile more than a screen away from the visible part
 *   of the list lets go of its picture (`src` removed), so only the pictures
 *   near the viewport are decoded at all. This is what bounds the large sizes on
 *   a high-DPI screen, where the drawn size is the picture's own.
 *
 * The tile reserves its width from the picture's header size (`aspect-ratio`),
 * so letting go of a picture never moves the layout.
 */

/** The box a picture fills (object-cover), in CSS pixels: its height, and the
    narrowest it may be — a narrow picture is widened to that and cropped. */
export interface PictureBox {
  height: number;
  minWidth: number;
}

/**
 * How many pixels tall the drawer's copy of a picture should be to stay sharp
 * in `box` at `scale` device pixels per CSS pixel: enough to cover the box's
 * height and its minimum width, rounded up to a multiple of 8 so a small change
 * of scale reuses the copy, and never more than the picture has.
 */
export function drawnPictureHeight(picture: PictureSize, box: PictureBox, scale: number): number {
  const cover = Math.max(box.height / picture.height, box.minWidth / picture.width);
  const wanted = Math.ceil((picture.height * cover * scale) / 8) * 8;
  return Math.min(picture.height, Math.max(8, wanted));
}

// ---------------------------------------------------------------------------
// Scaled copies, shared by every tile showing the same picture at one height
// ---------------------------------------------------------------------------

interface Copy {
  /** Tiles holding this copy. At none, its blob URL is revoked. */
  holders: number;
  /** The copy's URL once made: a blob URL, or the original when it needs no
      scaling or could not be scaled. */
  url: Promise<string>;
}

const copies = new Map<string, Map<number, Copy>>();

/** Scaling decodes the whole picture; two at a time keeps a 300-picture
    arrival from decoding 300 at once. */
const SCALING_AT_ONCE = 2;
const waiting: (() => void)[] = [];
let scaling = 0;

function whenFree(): Promise<() => void> {
  return new Promise((resolve) => {
    const start = () => {
      scaling++;
      resolve(() => {
        scaling--;
        waiting.shift()?.();
      });
    };
    if (scaling < SCALING_AT_ONCE) start();
    else waiting.push(start);
  });
}

function blobOf(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const type = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'image/jpeg';
  const binary = atob(dataUrl.slice(comma + 1));
  return new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))], { type });
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function drawInto(canvas: HTMLCanvasElement, source: CanvasImageSource): void {
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d context');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, canvas.width, canvas.height);
}

async function scaleDown(src: string, height: number): Promise<string> {
  const bitmap = await createImageBitmap(blobOf(src));
  try {
    if (bitmap.height <= height) return src;
    // Halve while more than twice too tall: one bilinear step from far above
    // skips pixels, and a knob's edge shimmers.
    let source: CanvasImageSource = bitmap;
    let h = bitmap.height;
    while (h / 2 >= height) {
      const half = canvasOf((bitmap.width * h) / 2 / bitmap.height, h / 2);
      drawInto(half, source);
      source = half;
      h = half.height;
    }
    const out = canvasOf((bitmap.width * height) / bitmap.height, height);
    drawInto(out, source);
    const blob = await new Promise<Blob | null>((resolve) =>
      out.toBlob(resolve, 'image/jpeg', 0.9),
    );
    return blob ? URL.createObjectURL(blob) : src;
  } finally {
    bitmap.close();
  }
}

/** Takes hold of `src`'s copy at `height`, making it if no tile has; the
    returned function lets go. A copy that fails is the original. */
function holdCopy(src: string, height: number): { url: Promise<string>; release: () => void } {
  let byHeight = copies.get(src);
  if (!byHeight) copies.set(src, (byHeight = new Map()));
  let copy = byHeight.get(height);
  if (!copy) {
    const made: Copy = {
      holders: 0,
      url: whenFree().then((done) =>
        (made.holders > 0 ? scaleDown(src, height) : Promise.resolve(src))
          .catch(() => src)
          .finally(done),
      ),
    };
    byHeight.set(height, (copy = made));
  }
  const held = copy;
  held.holders++;
  let released = false;
  return {
    url: held.url,
    release: () => {
      if (released) return;
      released = true;
      if (--held.holders > 0) return;
      byHeight.delete(height);
      if (byHeight.size === 0) copies.delete(src);
      void held.url.then((url) => {
        if (url !== src) URL.revokeObjectURL(url);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Distance from view: one observer per scrolling list
// ---------------------------------------------------------------------------

type Watcher = (near: boolean) => void;
const observers = new WeakMap<
  Element,
  { observer: IntersectionObserver; watchers: Map<Element, Watcher> }
>();

function watchNearness(element: Element, root: Element, watcher: Watcher): () => void {
  let entry = observers.get(root);
  if (!entry) {
    const watchers = new Map<Element, Watcher>();
    const observer = new IntersectionObserver(
      (changes) => {
        for (const change of changes) watchers.get(change.target)?.(change.isIntersecting);
      },
      // A screen's height above and below the visible part: scrolled into at
      // reading speed, a picture is ready before it arrives.
      { root, rootMargin: '100% 0px' },
    );
    observers.set(root, (entry = { observer, watchers }));
  }
  const { observer, watchers } = entry;
  watchers.set(element, watcher);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    watchers.delete(element);
  };
}

/**
 * Shows `src` on an `<img>` in the drawer: a copy `height` device pixels tall,
 * and only while the image is within a screen of `root`'s visible part. Until
 * the list is bound (`root` undefined, the first render) it shows nothing: the
 * attachment runs again with the root a moment later, and holding a copy for
 * every tile in between would queue every picture's scaling at once.
 */
export function drawerPicture(
  src: string,
  height: number,
  root: Element | undefined,
): Attachment<HTMLImageElement> {
  return (img) => {
    let live = true;
    let near = false;
    let url: string | undefined;
    let copy: ReturnType<typeof holdCopy> | undefined;

    const update = () => {
      if (!live) return;
      if (near && url) {
        if (img.getAttribute('src') !== url) img.src = url;
      } else img.removeAttribute('src');
    };

    const setNear = (now: boolean) => {
      near = now;
      if (near && !copy) {
        copy = holdCopy(src, height);
        void copy.url.then((made) => {
          url = made;
          update();
        });
      }
      update();
    };

    const stop = root ? watchNearness(img, root, setNear) : () => {};
    return () => {
      live = false;
      stop();
      copy?.release();
      img.removeAttribute('src');
    };
  };
}
