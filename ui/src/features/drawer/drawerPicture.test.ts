import { describe, expect, it } from 'vitest';
import {
  PATCH_PICTURE_HEIGHT_PX,
  PATCH_PICTURE_HEIGHTS,
  PATCH_PICTURE_MAX_WIDTH_PX,
  drawnPictureHeight,
  patchPictureWidth,
} from './drawerPicture';
import { MAX_PICTURE_ASPECT, MIN_PICTURE_ASPECT } from '../module/cardPicture';

const engine = { width: 600, height: 400 };

describe('drawnPictureHeight', () => {
  it('covers the box height at the screen scale', () => {
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 1)).toBe(72);
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 2)).toBe(144);
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 1.25)).toBe(90);
  });

  it('covers the minimum width when the picture is narrower than the box', () => {
    // A tall pedal, 200×400, in a 20-high, 30-wide chip: the width decides.
    expect(drawnPictureHeight({ width: 200, height: 400 }, { height: 20, minWidth: 30 }, 1)).toBe(
      60,
    );
  });

  it('never asks for more than the picture has', () => {
    expect(drawnPictureHeight(engine, { height: 192, minWidth: 144 }, 2.5)).toBe(400);
  });
});

describe('patchPictureWidth', () => {
  const width = (size?: { width: number; height: number }) =>
    patchPictureWidth(size, MIN_PICTURE_ASPECT, MAX_PICTURE_ASPECT);

  it("keeps the picture's proportions at the knob grid's height", () => {
    expect(width(engine)).toBe(PATCH_PICTURE_HEIGHT_PX * 1.5);
    expect(width({ width: 400, height: 400 })).toBe(PATCH_PICTURE_HEIGHT_PX);
  });

  it('takes a picture with no size for a 3:2 capture', () => {
    expect(width(undefined)).toBe(width(engine));
  });

  it('trims a tall picture to the narrowest kept shape', () => {
    expect(width({ width: 100, height: 400 })).toBe(
      Math.round(PATCH_PICTURE_HEIGHT_PX * MIN_PICTURE_ASPECT),
    );
  });

  it('never draws wider than the tile allows', () => {
    expect(width({ width: 1200, height: 200 })).toBe(PATCH_PICTURE_MAX_WIDTH_PX);
  });

  it('scales with the height the drawer size asks for', () => {
    expect(PATCH_PICTURE_HEIGHTS.small).toBeUndefined();
    expect(PATCH_PICTURE_HEIGHTS.medium).toBe(PATCH_PICTURE_HEIGHT_PX);
    const large = PATCH_PICTURE_HEIGHTS.large!;
    expect(patchPictureWidth(engine, MIN_PICTURE_ASPECT, MAX_PICTURE_ASPECT, large)).toBe(
      large * 1.5,
    );
    expect(
      patchPictureWidth(
        { width: 1200, height: 200 },
        MIN_PICTURE_ASPECT,
        MAX_PICTURE_ASPECT,
        large,
      ),
    ).toBe(large * 2);
  });
});
