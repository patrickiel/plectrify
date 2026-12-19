import type { PictureSize } from '../../lib/engine/pluginThumbnails';
import type { DrawerPluginSize } from '../../lib/engine/types';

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

/** The height of every picture in the drawer at each of its sizes
    (`AppSettings.drawerPluginSize`, chosen by its size switch): the plugin
    tiles' pictures, the plugin picture on a patch tile and a TONE3000 tile's
    photo alike, so a size reads as one size whatever the tile is. None at
    small, which is names only. */
export const DRAWER_PICTURE_HEIGHTS: Record<DrawerPluginSize, number | undefined> = {
  small: undefined,
  medium: 72,
  large: 128,
  xlarge: 192,
};

/** The patch tiles' picture heights: the drawer's (see above). */
export const PATCH_PICTURE_HEIGHTS = DRAWER_PICTURE_HEIGHTS;

/** The narrowest a drawer tile is, in CSS pixels. Enough for a title and a TONE3000 credit to read on one line each. */
export const PATCH_TILE_MIN_WIDTH_CAP = 176;

/** A TONE3000 tile's photo is drawn at this shape: their artwork is a wide
    photograph, and the engine sends no size for it. */
export const TONE_PHOTO_ASPECT = 16 / 9;

/** How much taller a patch tile is than the drawer's picture height: the band
    its caption (title and credit) is laid over. The picture runs behind the
    caption on a scrim, so what shows above it is as tall as every other
    picture in the drawer at this size. */
export const PATCH_COVER_CAPTION_PX = 44;

/**
 * The box a drawer tile — patch or plugin — fills at the drawer's `size`, in
 * CSS pixels, or undefined at small, which is names only. Every tile is this one size,
 * whatever picture it shows, so a row of them lines up: as wide as a tone's
 * photo at the drawer's picture height (and never narrower than
 * `PATCH_TILE_MIN_WIDTH_CAP`), as tall as that height plus the caption band.
 * The TONE3000 browse tile beside them takes the same width.
 */
export function patchCoverBox(
  size: DrawerPluginSize,
): { width: number; height: number } | undefined {
  const height = PATCH_PICTURE_HEIGHTS[size];
  if (height === undefined) return undefined;
  return {
    width: Math.max(PATCH_TILE_MIN_WIDTH_CAP, Math.round(height * TONE_PHOTO_ASPECT)),
    height: height + PATCH_COVER_CAPTION_PX,
  };
}
