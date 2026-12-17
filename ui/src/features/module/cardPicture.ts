import type { ModulePicture } from '../../lib/engine/moduleAppearance';
import type { PictureSize } from '../../lib/engine/pluginThumbnails';
import type { RackPictures } from '../../lib/engine/types';

/**
 * The picture on a module card (issue #84): the TONE3000 tone's photo when the
 * module plays one, otherwise its plugin's drawer picture, drawn as the card's
 * cover — full width across the top, the title over it (#102). The rules that decide whether it shows and how large it is drawn
 * are here, pure, so the card only measures and renders.
 */

/** The height of a card's cover (#102): the picture across the top of the
    card, with the title laid over it. The same on every card, so a row of
    modules reads as a row of pictures whatever controls sit below them. */
export const COVER_HEIGHT_PX = 168;

/** The narrowest a cover is drawn. The card is as wide as its controls and
    title decide; a card with one knob, or none, would otherwise show a sliver
    of picture too narrow to recognise an amp in. */
export const COVER_MIN_WIDTH_PX = 232;

/** How far a plugin picture's proportions are honoured when widening a cover
    for it. An editor capture is landscape (stored up to 600×400); only a
    picture past these is trimmed, so a banner does not make the card as wide
    as the rack. The same range the drawer's tiles keep. */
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

/** The narrowest a cover may be for a picture of `size`: as wide as a plugin
    picture's proportions call for at the cover's height (within the kept
    range), so a landscape editor capture is not cropped to its middle on a
    card with few controls — and never narrower than `COVER_MIN_WIDTH_PX`. A
    tone's photograph passes no size and gets the floor. A card whose controls
    are wider widens the cover with it; the picture then covers the box,
    cropped top and bottom. */
export function coverMinWidth(size: PictureSize | undefined, height = COVER_HEIGHT_PX): number {
  if (!size) return COVER_MIN_WIDTH_PX;
  const aspect = size.width / size.height;
  const kept = Math.min(MAX_PICTURE_ASPECT, Math.max(MIN_PICTURE_ASPECT, aspect));
  return Math.max(COVER_MIN_WIDTH_PX, Math.round(height * kept));
}

/** The aspect a plugin picture is assumed to have when the engine sent no
    size, as a size — what `coverMinWidth` and the copy choice are given. */
export const ASSUMED_PICTURE_SIZE: PictureSize = { width: 600, height: 600 / DEFAULT_ASPECT };
