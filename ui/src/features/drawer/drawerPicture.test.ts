import { describe, expect, it } from 'vitest';
import {
  PATCH_COVER_CAPTION_PX,
  PATCH_PICTURE_HEIGHTS,
  PATCH_TILE_MIN_WIDTH_CAP,
  drawnPictureHeight,
  patchCoverBox,
} from './drawerPicture';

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

describe('patchCoverBox', () => {
  it('is names only at small', () => {
    expect(patchCoverBox('small')).toBeUndefined();
  });

  it('is the picture height plus the caption band', () => {
    for (const size of ['medium', 'large', 'xlarge'] as const)
      expect(patchCoverBox(size)?.height).toBe(
        PATCH_PICTURE_HEIGHTS[size]! + PATCH_COVER_CAPTION_PX,
      );
  });

  it('is never narrower than a line of caption needs', () => {
    expect(patchCoverBox('medium')?.width).toBe(PATCH_TILE_MIN_WIDTH_CAP);
  });

  it("widens to a tone photo's shape once that is wider", () => {
    const xl = PATCH_PICTURE_HEIGHTS.xlarge!;
    expect(patchCoverBox('xlarge')?.width).toBe(Math.round((xl * 16) / 9));
  });
});
