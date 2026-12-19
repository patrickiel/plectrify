/**
 * The pure half of dragging a tile into place among others laid out in
 * wrapped rows: where it belongs for a pointer position, and the order that
 * makes. The DOM half — the tile that follows the pointer, the others sliding
 * aside — is `TileSort` (tileSort.svelte.ts).
 */

/** A tile's layout box, in any one coordinate space shared with the pointer. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where among `boxes` — the other tiles, in reading order, the dragged one left
 * out — a tile dropped at (`x`, `y`) belongs: how many of them it comes after.
 * A box comes before the pointer if its row is wholly above it, or if the
 * pointer is in its row and past its centre.
 *
 * Centres rather than edges, and measured on the live layout, is what keeps it
 * still: once a neighbour has slid aside to make room its centre has moved past
 * the pointer, so the pointer has to travel back across it to undo the move
 * rather than wobbling on the boundary that caused it.
 */
export function insertionIndex(boxes: readonly Box[], x: number, y: number): number {
  let index = 0;
  for (const box of boxes) {
    const rowAbove = y >= box.top + box.height;
    const sameRow = y >= box.top && !rowAbove;
    if (rowAbove || (sameRow && x > box.left + box.width / 2)) index++;
  }
  return index;
}

/**
 * `keys` with `key` moved to `index` among `shown` — the other tiles on
 * screen, in order. `keys` is every one of them, including those a search has
 * left off screen, so a move while searching places the tile before the shown
 * one it landed before (or after the last shown one) and leaves every hidden
 * one where it was.
 */
export function placeAmong(
  keys: readonly string[],
  key: string,
  shown: readonly string[],
  index: number,
): string[] {
  const rest = keys.filter((k) => k !== key);
  if (shown.length === 0) return [...keys];
  const at =
    index < shown.length ? rest.indexOf(shown[index]) : rest.indexOf(shown[shown.length - 1]) + 1;
  if (at < 0) return [...keys];
  return placeAt(keys, key, at);
}

/** `keys` with `key` taken out and put back at `index` among the rest. */
export function placeAt(keys: readonly string[], key: string, index: number): string[] {
  const rest = keys.filter((k) => k !== key);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}
