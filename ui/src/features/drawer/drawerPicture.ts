import type { PictureSize } from '../../lib/engine/pluginThumbnails';

/**
 * Which of a plugin picture's sizes the drawer draws.
 *
 * A browser decodes a picture at its own size whatever size it is drawn at:
 * with 300 plugins, the engine's 600×400 pictures alone held about 200 MB once
 * all had been on screen, the same for a 20-pixel chip as for an extra-large
 * tile. So the engine stores smaller copies of every picture
 * (`PluginThumbnailStore::copyHeights`), the web view serves them as files, and
 * each tile draws the shortest one that covers the device pixels of its box
 * (`drawerPictureFor`), with `loading="lazy"` leaving the browser to fetch
 * only what comes near view.
 *
 * Measured and dropped: copies made in the page (decoding and re-encoding every
 * picture held memory and stalled scrolling); copies sent as data inside events
 * (the page held every picture's bytes whether shown or not); and letting go of
 * pictures far from view, which bought nothing — what a browser keeps decoded
 * after a scroll is a cache it gives back under memory pressure (in Chrome, all
 * of it).
 */

/** The box a picture fills (object-cover), in CSS pixels: its height, and the
    narrowest it may be — a narrow picture is widened to that and cropped. */
export interface PictureBox {
  height: number;
  minWidth: number;
}

/**
 * How many pixels tall a picture has to be to stay sharp in `box` at `scale`
 * device pixels per CSS pixel: enough to cover the box's height and its minimum
 * width, and never more than the picture has.
 */
export function drawnPictureHeight(picture: PictureSize, box: PictureBox, scale: number): number {
  const cover = Math.max(box.height / picture.height, box.minWidth / picture.width);
  return Math.min(picture.height, Math.max(1, Math.ceil(picture.height * cover * scale)));
}
