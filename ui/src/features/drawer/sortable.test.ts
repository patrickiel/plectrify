import { describe, expect, it } from 'vitest';
import { insertionIndex, placeAmong, placeAt, sameOrder, type Box } from './sortable';

/** Tiles 100 wide and 50 tall, `perRow` to a row, 10 apart. */
function grid(count: number, perRow: number): Box[] {
  return Array.from({ length: count }, (_, i) => ({
    left: (i % perRow) * 110,
    top: Math.floor(i / perRow) * 60,
    width: 100,
    height: 50,
  }));
}

describe('insertionIndex', () => {
  const boxes = grid(5, 3); // rows: [0 1 2] [3 4]

  it('is the start before every tile', () => {
    expect(insertionIndex(boxes, 10, 10)).toBe(0);
    expect(insertionIndex(boxes, -50, -50)).toBe(0);
  });

  it('counts the tiles in the row whose centre the pointer is past', () => {
    expect(insertionIndex(boxes, 60, 25)).toBe(1);
    expect(insertionIndex(boxes, 200, 25)).toBe(2);
    expect(insertionIndex(boxes, 300, 25)).toBe(3);
  });

  it('counts every tile in the rows above', () => {
    expect(insertionIndex(boxes, 10, 85)).toBe(3);
    expect(insertionIndex(boxes, 120, 85)).toBe(4);
    expect(insertionIndex(boxes, 500, 85)).toBe(5);
  });

  it('puts the gap between rows at the start of the next one', () => {
    expect(insertionIndex(boxes, 300, 55)).toBe(3);
  });

  it('is the end below everything', () => {
    expect(insertionIndex(boxes, 0, 500)).toBe(5);
  });

  it('holds still once a neighbour has slid past the pointer', () => {
    // Four in a row with the gap at 1: A [·] B C. Past B's centre, the gap
    // moves after B, and B slides into the gap's old place…
    const before = [0, 2, 3].map((slot) => ({ left: slot * 110, top: 0, width: 100, height: 50 }));
    expect(insertionIndex(before, 280, 25)).toBe(2);
    // …which leaves its centre well behind the pointer: the same answer again.
    const after = [0, 1, 3].map((slot) => ({ left: slot * 110, top: 0, width: 100, height: 50 }));
    expect(insertionIndex(after, 280, 25)).toBe(2);
    // Only travelling back across B's new centre undoes it.
    expect(insertionIndex(after, 150, 25)).toBe(1);
  });
});

describe('placeAt', () => {
  it('moves a key to an index among the others', () => {
    expect(placeAt(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(placeAt(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(placeAt(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'b', 'c']);
  });

  it('clamps an index past either end', () => {
    expect(placeAt(['a', 'b', 'c'], 'a', 9)).toEqual(['b', 'c', 'a']);
    expect(placeAt(['a', 'b', 'c'], 'c', -3)).toEqual(['c', 'a', 'b']);
  });
});

describe('placeAmong', () => {
  const keys = ['a', 'x', 'b', 'y', 'c'];

  it('is placeAt when every tile is shown', () => {
    expect(placeAmong(['a', 'b', 'c'], 'a', ['b', 'c'], 1)).toEqual(['b', 'a', 'c']);
    expect(placeAmong(['a', 'b', 'c'], 'a', ['b', 'c'], 2)).toEqual(['b', 'c', 'a']);
  });

  it('lands before the shown tile at the index, leaving hidden ones in place', () => {
    // Shown: a b c (x and y filtered out); dragging c to the front.
    expect(placeAmong(keys, 'c', ['a', 'b'], 0)).toEqual(['c', 'a', 'x', 'b', 'y']);
    expect(placeAmong(keys, 'c', ['a', 'b'], 1)).toEqual(['a', 'x', 'c', 'b', 'y']);
  });

  it('lands right after the last shown tile at the end', () => {
    expect(placeAmong(keys, 'a', ['b', 'c'], 2)).toEqual(['x', 'b', 'y', 'c', 'a']);
    expect(placeAmong(keys, 'c', ['a', 'b'], 2)).toEqual(['a', 'x', 'b', 'c', 'y']);
  });

  it('changes nothing with no other tile shown', () => {
    expect(placeAmong(keys, 'a', [], 0)).toEqual(keys);
  });
});

describe('sameOrder', () => {
  it('compares element by element', () => {
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOrder(['a'], ['a', 'b'])).toBe(false);
  });
});
