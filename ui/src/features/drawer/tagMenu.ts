import { cleanTag } from '../../lib/engine/drawerTags';

/**
 * The rows of a card's tag menu (DrawerTagMenu): what typing into its field
 * offers. Pure, so the menu stays presentation and the matching is testable.
 *
 * With nothing typed, Favourites leads, then every tag in use. Typing narrows
 * the tags to those containing the text (any case), and offers to create it
 * as a new tag unless one already has that name — any case again, since
 * `canonicalTag` would join it to the existing one rather than start a second.
 */
export type TagMenuRow =
  | { kind: 'favourite'; on: boolean }
  | { kind: 'tag'; tag: string; on: boolean; count: number }
  | { kind: 'create'; tag: string };

export function tagMenuRows(input: {
  query: string;
  /** Every tag in use, in the order the chips offer them. */
  allTags: readonly string[];
  /** The tags this card carries. */
  carried: readonly string[];
  favorite: boolean;
  /** How many cards carry each tag. */
  counts: ReadonlyMap<string, number>;
}): TagMenuRow[] {
  const typed = cleanTag(input.query);
  const q = typed.toLowerCase();
  const rows: TagMenuRow[] = [];
  if (!q) rows.push({ kind: 'favourite', on: input.favorite });
  for (const tag of input.allTags) {
    if (q && !tag.toLowerCase().includes(q)) continue;
    rows.push({
      kind: 'tag',
      tag,
      on: input.carried.includes(tag),
      count: input.counts.get(tag) ?? 0,
    });
  }
  if (q && !input.allTags.some((t) => t.toLowerCase() === q))
    rows.push({ kind: 'create', tag: typed });
  return rows;
}
