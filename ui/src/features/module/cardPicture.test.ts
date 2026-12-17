import { describe, expect, it } from 'vitest';
import {
  ASSUMED_PICTURE_SIZE,
  COVER_MIN_WIDTH_PX,
  coverMinWidth,
  showsCardPicture,
} from './cardPicture';

describe('showsCardPicture', () => {
  it("follows the module's own choice at Per module, showing by default", () => {
    expect(showsCardPicture(undefined, 'perModule')).toBe(true);
    expect(showsCardPicture('show', 'perModule')).toBe(true);
    expect(showsCardPicture('hide', 'perModule')).toBe(false);
  });

  it("overrides every module's choice at Show all and Hide all", () => {
    expect(showsCardPicture('hide', 'showAll')).toBe(true);
    expect(showsCardPicture(undefined, 'showAll')).toBe(true);
    expect(showsCardPicture('show', 'hideAll')).toBe(false);
    expect(showsCardPicture(undefined, 'hideAll')).toBe(false);
  });
});

describe('coverMinWidth', () => {
  it("widens a cover to a landscape capture's own proportions", () => {
    expect(coverMinWidth({ width: 600, height: 356 }, 168)).toBe(283);
  });

  it('never goes below the floor', () => {
    expect(coverMinWidth({ width: 489, height: 400 }, 168)).toBe(COVER_MIN_WIDTH_PX);
    expect(coverMinWidth(undefined)).toBe(COVER_MIN_WIDTH_PX);
  });

  it('trims only extreme shapes', () => {
    expect(coverMinWidth({ width: 2000, height: 100 }, 168)).toBe(420);
  });

  it('assumes an editor capture when the size is unknown', () => {
    expect(coverMinWidth(ASSUMED_PICTURE_SIZE, 168)).toBe(252);
  });
});
