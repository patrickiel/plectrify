import { describe, expect, it } from 'vitest';
import { cardPictureWidth, showsCardPicture } from './cardPicture';

describe('showsCardPicture', () => {
  it('follows the global setting while the module is at Default', () => {
    expect(showsCardPicture(undefined, 'show')).toBe(true);
    expect(showsCardPicture(undefined, 'hide')).toBe(false);
  });

  it("keeps a module's own choice whatever the global setting says", () => {
    expect(showsCardPicture('show', 'hide')).toBe(true);
    expect(showsCardPicture('hide', 'show')).toBe(false);
    expect(showsCardPicture('show', 'show')).toBe(true);
    expect(showsCardPicture('hide', 'hide')).toBe(false);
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
