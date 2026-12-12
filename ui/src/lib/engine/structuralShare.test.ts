import { describe, expect, it } from 'vitest';
import { shareStructure } from './structuralShare';

const module = (id: string, value: number) => ({
  id,
  name: 'Amp',
  bypassed: false,
  params: [
    { knobId: `${id}-a`, paramIndex: 0, value, text: undefined },
    { knobId: `${id}-b`, paramIndex: 1, value: 0.5, text: '5.0' },
  ],
});

describe('shareStructure', () => {
  it('returns the previous object when everything is equal', () => {
    const prev = module('m1', 0.2);
    expect(shareStructure(prev, module('m1', 0.2))).toBe(prev);
  });

  it('keeps unchanged siblings and replaces only the changed path', () => {
    const prev = module('m1', 0.2);
    const next = shareStructure(prev, module('m1', 0.7));
    expect(next).not.toBe(prev);
    expect(next.params).not.toBe(prev.params);
    expect(next.params[0]).not.toBe(prev.params[0]);
    expect(next.params[0].value).toBe(0.7);
    expect(next.params[1]).toBe(prev.params[1]);
  });

  it('shares unchanged elements of an array that changed elsewhere', () => {
    const prev = [module('m1', 0.2), module('m2', 0.4)];
    const next = shareStructure(prev, [module('m1', 0.2), module('m2', 0.9)]);
    expect(next).not.toBe(prev);
    expect(next[0]).toBe(prev[0]);
    expect(next[1]).not.toBe(prev[1]);
  });

  it('treats a different length as a change', () => {
    const prev = [1, 2, 3];
    const shorter = shareStructure(prev, [1, 2]);
    expect(shorter).not.toBe(prev);
    expect(shorter).toEqual([1, 2]);
    expect(shareStructure([1, 2], [1, 2, 3])).toEqual([1, 2, 3]);
  });

  it('treats an added or removed key as a change, even one holding undefined', () => {
    const prev: Record<string, unknown> = { a: 1 };
    expect(shareStructure(prev, { a: 1, b: undefined })).not.toBe(prev);
    expect(shareStructure({ a: 1, b: undefined }, { a: 1 })).toEqual({ a: 1 });
    const swapped = shareStructure({ a: 1, b: undefined } as Record<string, unknown>, {
      a: 1,
      c: undefined,
    });
    expect(Object.keys(swapped)).toEqual(['a', 'c']);
  });

  it('never modifies either argument', () => {
    const prev = module('m1', 0.2);
    const next = module('m1', 0.7);
    const prevCopy = structuredClone(prev);
    const nextCopy = structuredClone(next);
    shareStructure(prev, next);
    expect(prev).toEqual(prevCopy);
    expect(next).toEqual(nextCopy);
  });

  it('compares NaN as equal and signed zeros as different, like Object.is', () => {
    const prev = { v: NaN, z: 0 };
    expect(shareStructure(prev, { v: NaN, z: 0 })).toBe(prev);
    expect(shareStructure(prev, { v: NaN, z: -0 })).not.toBe(prev);
  });

  it('does not walk class instances', () => {
    const set = new Set([1]);
    const prev = { s: set };
    expect(shareStructure(prev, { s: set })).toBe(prev);
    expect(shareStructure(prev, { s: new Set([1]) })).not.toBe(prev);
  });

  it('accepts a missing previous value', () => {
    const next = module('m1', 0.2);
    expect(shareStructure(undefined, next)).toBe(next);
  });
});
