import { describe, expect, it } from 'vitest';
import {
  estimateSectionHeight,
  FALLBACK_SECTION_HEIGHT,
  type SectionMeasure,
} from './sectionHeights';

const known = (entries: Record<string, SectionMeasure>) => new Map(Object.entries(entries));

describe('estimateSectionHeight', () => {
  it('falls back when nothing has been measured', () => {
    expect(estimateSectionHeight(new Map(), 'plugins:medium:Acme', 12)).toBe(
      FALLBACK_SECTION_HEIGHT,
    );
  });

  it('returns the measured height while the count is unchanged', () => {
    const m = known({ a: { height: 517, count: 20 } });
    expect(estimateSectionHeight(m, 'a', 20)).toBe(517);
  });

  it('scales its own height per item when the count moved', () => {
    const m = known({ a: { height: 400, count: 20 } });
    expect(estimateSectionHeight(m, 'a', 30)).toBe(600);
  });

  it('uses the average per item over measured sections for a new one', () => {
    const m = known({ a: { height: 400, count: 20 }, b: { height: 200, count: 20 } });
    expect(estimateSectionHeight(m, 'c', 10)).toBe(150);
  });

  it('never claims less than one row', () => {
    const m = known({ a: { height: 400, count: 400 } });
    expect(estimateSectionHeight(m, 'b', 1)).toBe(48);
    expect(estimateSectionHeight(m, 'b', 0)).toBe(48);
  });
});
