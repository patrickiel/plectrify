/** Remembered heights for the drawer's sections, which render with
    `content-visibility: auto` so that only the ones near the viewport are
    styled, laid out and painted. A skipped section takes the height it is told
    (`contain-intrinsic-size`), and the browser only remembers a real one on the
    element that showed it: the tab panel is remounted per tab, so without this
    every section above a restored scroll offset would come back at a guess, and
    the offset would land somewhere else.

    Kept per tab and tile size (one map each, see `ModuleDrawer`) and keyed by
    the heading: what decides a section's height and can change while the
    drawer is open. The item count is stored with the height rather than in
    the key, so a section that gained a plugin is still estimated from its own
    last height per item.

    A section is only ever skipped at a height measured with the items it
    holds now. The estimates are for what is not on the page yet: the sections
    and items a long tab has still to draw, which it holds room for. */

/** One measured section: its height in CSS pixels and the items it held. */
export interface SectionMeasure {
  height: number;
  count: number;
}

/** The guess for a section no measurement says anything about: a few rows. */
export const FALLBACK_SECTION_HEIGHT = 320;

/** The height a skipped section should claim. Its own measurement when the
    item count still matches; otherwise its item count at the measured height
    per item (its own, or the average over every section measured), so a long
    section is guessed long; otherwise the fallback. Never below one row's
    worth, since an empty-looking section would pull the next ones into view
    and render them for nothing. */
export function estimateSectionHeight(
  known: ReadonlyMap<string, SectionMeasure>,
  key: string,
  count: number,
): number {
  const own = known.get(key);
  if (own && own.count === count) return own.height;
  let perItem: number | undefined;
  if (own && own.count > 0) {
    perItem = own.height / own.count;
  } else {
    let height = 0;
    let items = 0;
    for (const m of known.values()) {
      height += m.height;
      items += m.count;
    }
    if (items > 0) perItem = height / items;
  }
  if (perItem === undefined) return FALLBACK_SECTION_HEIGHT;
  return Math.max(48, Math.round(perItem * Math.max(1, count)));
}
