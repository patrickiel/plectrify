import { describe, expect, it } from 'vitest';
import { drawnPictureHeight } from './drawerPicture';

const engine = { width: 600, height: 400 };

describe('drawnPictureHeight', () => {
  it('covers the box height at the screen scale, in steps of 8', () => {
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 1)).toBe(72);
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 2)).toBe(144);
    expect(drawnPictureHeight(engine, { height: 72, minWidth: 56 }, 1.25)).toBe(96);
  });

  it('covers the minimum width when the picture is narrower than the box', () => {
    // A tall pedal, 200×400, in a 20-high, 30-wide chip: the width decides.
    expect(drawnPictureHeight({ width: 200, height: 400 }, { height: 20, minWidth: 30 }, 1)).toBe(
      64,
    );
  });

  it('never asks for more than the picture has', () => {
    expect(drawnPictureHeight(engine, { height: 192, minWidth: 144 }, 2.5)).toBe(400);
  });

  it('never asks for nothing', () => {
    expect(drawnPictureHeight(engine, { height: 1, minWidth: 1 }, 1)).toBe(8);
  });
});
