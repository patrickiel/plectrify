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

/** The medium height, what `patchPictureWidth` assumes when given none. */
export const PATCH_PICTURE_HEIGHT_PX = DRAWER_PICTURE_HEIGHTS.medium!;

/** The narrowest cap on a patch tile's width, in CSS pixels — a plugin
    tile's widest at medium. A tile may grow to it past its picture's own
    width so the line under the picture stays whole; the picture then covers
    the wider box. */
export const PATCH_TILE_MIN_WIDTH_CAP = 176;

/** A TONE3000 tile's photo is drawn at this shape: their artwork is a wide
    photograph, and the engine sends no size for it. */
export const TONE_PHOTO_ASPECT = 16 / 9;

/** How many times its height a patch tile's picture may be wide. A tile is a
    preview beside a row of others; past this a banner-shaped picture is
    cropped to its middle rather than making the tile as wide as the drawer. */
export const PATCH_PICTURE_MAX_ASPECT = 2;

/** The widest a patch tile draws its picture at the medium height. */
export const PATCH_PICTURE_MAX_WIDTH_PX = PATCH_PICTURE_HEIGHT_PX * PATCH_PICTURE_MAX_ASPECT;

/**
 * How wide a patch tile draws its plugin's picture at `height`: the picture's
 * own proportions, kept within the range the card and the plugin tiles keep
 * (`minAspect`–`maxAspect`) and never wider than `PATCH_PICTURE_MAX_ASPECT`
 * times the height. A picture whose size the engine did not send is taken for
 * an editor capture's 3:2.
 */
export function patchPictureWidth(
  size: PictureSize | undefined,
  minAspect: number,
  maxAspect: number,
  height = PATCH_PICTURE_HEIGHT_PX,
): number {
  const aspect = size && size.height > 0 ? size.width / size.height : 3 / 2;
  const kept = Math.min(maxAspect, PATCH_PICTURE_MAX_ASPECT, Math.max(minAspect, aspect));
  return Math.round(height * kept);
}
