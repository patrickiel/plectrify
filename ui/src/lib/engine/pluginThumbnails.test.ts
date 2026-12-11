import { describe, expect, it } from 'vitest';
import {
  applyThumbnailEvent,
  applyThumbnailStatus,
  describeThumbnailFailure,
  EMPTY_THUMBNAILS,
  thumbnailFor,
  thumbnailStatusFor,
} from './pluginThumbnails';

const PNG = 'data:image/jpeg;base64,AAAA';

describe('applyThumbnailEvent', () => {
  it('adds a picture under the plugin identity', () => {
    const state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'vst3',
      image: PNG,
    });
    expect(thumbnailFor(state, { name: 'Amp', format: 'vst3' })).toBe(PNG);
    expect(thumbnailFor(state, { name: 'Amp' })).toBe(PNG);
    expect(thumbnailFor(state, { name: 'Amp', format: 'legacy' })).toBeUndefined();
  });

  it('keeps the two formats of one name apart', () => {
    let state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'legacy',
      image: PNG,
    });
    state = applyThumbnailEvent(state, { name: 'Amp', format: 'vst3', image: `${PNG}B` });
    expect(thumbnailFor(state, { name: 'Amp', format: 'legacy' })).toBe(PNG);
    expect(thumbnailFor(state, { name: 'Amp', format: 'vst3' })).toBe(`${PNG}B`);
  });

  it('removes a picture when the event carries none', () => {
    const added = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'vst3',
      image: PNG,
    });
    const removed = applyThumbnailEvent(added, { name: 'Amp', format: 'vst3', image: '' });
    expect(thumbnailFor(removed, { name: 'Amp' })).toBeUndefined();
  });

  it('leaves the state alone for malformed events', () => {
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, null)).toBe(EMPTY_THUMBNAILS);
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: '', image: PNG })).toBe(EMPTY_THUMBNAILS);
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: '' })).toBe(
      EMPTY_THUMBNAILS,
    );
    // Only image data URLs are ever put in an <img>.
    const state = applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: 'https://x/y.png' });
    expect(thumbnailFor(state, { name: 'Amp' })).toBeUndefined();
  });
});

describe('applyThumbnailStatus', () => {
  it('records the phase per plugin', () => {
    const state = applyThumbnailStatus(EMPTY_THUMBNAILS, { name: 'Amp', phase: 'capturing' });
    expect(thumbnailStatusFor(state, { name: 'Amp' })).toEqual({ phase: 'capturing' });
  });

  it('keeps a known failure reason and maps an unknown one', () => {
    const blank = applyThumbnailStatus(EMPTY_THUMBNAILS, {
      name: 'Amp',
      phase: 'failed',
      reason: 'blank',
    });
    expect(thumbnailStatusFor(blank, { name: 'Amp' })).toEqual({
      phase: 'failed',
      reason: 'blank',
    });

    const odd = applyThumbnailStatus(EMPTY_THUMBNAILS, {
      name: 'Amp',
      phase: 'failed',
      reason: 'cosmic-rays',
    });
    expect(thumbnailStatusFor(odd, { name: 'Amp' })?.reason).toBe('unavailable');
  });

  it('ignores an unknown phase', () => {
    expect(applyThumbnailStatus(EMPTY_THUMBNAILS, { name: 'Amp', phase: 'nope' })).toBe(
      EMPTY_THUMBNAILS,
    );
  });
});

describe('describeThumbnailFailure', () => {
  it('has wording for every reason', () => {
    for (const reason of [
      'blank',
      'noEditor',
      'unavailable',
      'closed',
      'unreadable',
      'writeFailed',
    ] as const) {
      expect(describeThumbnailFailure(reason).length).toBeGreaterThan(10);
    }
  });

  it('never names the older plugin format', () => {
    for (const reason of ['blank', 'noEditor', 'unavailable', undefined] as const)
      expect(describeThumbnailFailure(reason).toLowerCase()).not.toContain('vst');
  });
});
