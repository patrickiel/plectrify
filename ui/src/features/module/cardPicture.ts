import type { ModulePicture } from '../../lib/engine/moduleAppearance';
import type { PictureSize } from '../../lib/engine/pluginThumbnails';
import type { RackPictures } from '../../lib/engine/types';

/**
 * The picture on a module card (issue #84): the TONE3000 tone's photo when the
 * module plays one, otherwise its plugin's drawer picture, left of the
 * controls. The rules that decide whether it shows and how large it is drawn
 * are here, pure, so the card only measures and renders.
 */

/** The tallest a card's picture is drawn: the two-row knob block a TONE3000
    module normally has. The controls column's measured height is a ceiling
    under it, so a slimmer card gets a smaller picture rather than a taller
    card. */
export const CARD_PICTURE_PX = 152;

/** The height of a picture on a card with no controls beside it, whose
    header would otherwise be the whole card: one knob row, the grid's own
    minimum (`min-h-20`). */
export const BARE_CARD_PICTURE_PX = 80;

/** How far a plugin picture's proportions are kept. An editor capture is
    landscape (stored up to 600×400) and is shown whole, never cropped to a
    square; only a picture past these is trimmed, so a banner does not make
    the card as wide as the rack. The same range the drawer's tiles keep. */
export const MIN_PICTURE_ASPECT = 0.75;
export const MAX_PICTURE_ASPECT = 2.5;

/** The aspect assumed for a picture whose size the engine did not send — an
    editor capture's. */
const DEFAULT_ASPECT = 3 / 2;

/** Whether a card shows its picture: its own choice when it made one, else the
    global setting. The global setting is the default, not a master switch. */
export function showsCardPicture(choice: ModulePicture | undefined, global: RackPictures): boolean {
  return (choice ?? global) === 'show';
}

/** How tall the picture is drawn, given the measured height of the controls
    beside it, or null when there are none. 0 until a measurement arrives. */
export function cardPictureHeight(controlsHeight: number | null): number {
  if (controlsHeight === null) return BARE_CARD_PICTURE_PX;
  return controlsHeight > 0 ? Math.min(CARD_PICTURE_PX, controlsHeight) : 0;
}

/** The width a plugin picture is drawn at for `height`: as wide as its
    proportions call for, within the kept range. */
export function cardPictureWidth(size: PictureSize | undefined, height: number): number {
  const aspect = size ? size.width / size.height : DEFAULT_ASPECT;
  const kept = Math.min(MAX_PICTURE_ASPECT, Math.max(MIN_PICTURE_ASPECT, aspect));
  return Math.round(height * kept);
}
