import { describe, expect, it } from 'vitest';
import { cardPictureWidth, showsCardPicture } from './cardPicture';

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

describe('cardPictureWidth', () => {
  it("keeps an editor capture's own proportions", () => {
    expect(cardPictureWidth({ width: 600, height: 400 }, 152)).toBe(228);
    expect(cardPictureWidth({ width: 400, height: 400 }, 152)).toBe(152);
  });

  it('trims only extreme shapes', () => {
    expect(cardPictureWidth({ width: 2000, height: 100 }, 100)).toBe(250);
    expect(cardPictureWidth({ width: 100, height: 1000 }, 100)).toBe(75);
  });

  it('assumes a capture when the size is unknown', () => {
    expect(cardPictureWidth(undefined, 80)).toBe(120);
  });
});
