import type { ModulePicture } from '../../lib/engine/moduleAppearance';
import type { PictureSize } from '../../lib/engine/pluginThumbnails';
import type { RackPictures } from '../../lib/engine/types';

/**
 * The picture on a module card (issue #84): the TONE3000 tone's photo when the
 * module plays one, otherwise its plugin's drawer picture, left of the
 * controls. The rules that decide whether it shows and how large it is drawn
 * are here, pure, so the card only measures and renders.
 */

/** The height every card's picture is drawn at: the two-row knob block a
    TONE3000 module normally has. The same on every card, whatever controls
    sit beside it, so a row of modules reads as a row of pictures; a card with
    fewer controls grows to it. */
export const CARD_PICTURE_PX = 152;

/** How far a plugin picture's proportions are kept. An editor capture is
    landscape (stored up to 600×400) and is shown whole, never cropped to a
    square; only a picture past these is trimmed, so a banner does not make
    the card as wide as the rack. The same range the drawer's tiles keep. */
export const MIN_PICTURE_ASPECT = 0.75;
export const MAX_PICTURE_ASPECT = 2.5;

/** The aspect assumed for a picture whose size the engine did not send — an
    editor capture's. */
const DEFAULT_ASPECT = 3 / 2;

/** Whether a card shows its picture. Settings decides first: Show all and
    Hide all hold for every card, whatever the card says. Only at Per module
    does the card's own choice count, and a card that never made one shows
    its picture. */
export function showsCardPicture(choice: ModulePicture | undefined, global: RackPictures): boolean {
  if (global === 'showAll') return true;
  if (global === 'hideAll') return false;
  return choice !== 'hide';
}

/** The width a plugin picture is drawn at for `height`: as wide as its
    proportions call for, within the kept range. */
export function cardPictureWidth(size: PictureSize | undefined, height: number): number {
  const aspect = size ? size.width / size.height : DEFAULT_ASPECT;
  const kept = Math.min(MAX_PICTURE_ASPECT, Math.max(MIN_PICTURE_ASPECT, aspect));
  return Math.round(height * kept);
}
