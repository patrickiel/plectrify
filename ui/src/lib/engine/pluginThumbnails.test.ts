import { describe, expect, it } from 'vitest';
import {
  applyThumbnailBatch,
  batchTargets,
  describeBatchOutcome,
  applyThumbnailEvent,
  applyThumbnailStatus,
  describeThumbnailFailure,
  EMPTY_THUMBNAILS,
  pictureSize,
  thumbnailFor,
  thumbnailSizeFor,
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

describe('applyThumbnailBatch', () => {
  it('tracks a run and keeps its summary once idle pushes arrive', () => {
    let state = applyThumbnailBatch(EMPTY_THUMBNAILS, {
      running: true,
      total: 4,
      captured: 1,
      failed: 0,
      skipped: 0,
      current: 'Nova',
      crashed: [],
    });
    expect(state.batch).toMatchObject({ running: true, total: 4, captured: 1, current: 'Nova' });

    state = applyThumbnailBatch(state, {
      running: false,
      finished: true,
      total: 4,
      captured: 3,
      failed: 1,
      skipped: 0,
      crashed: ['Crashy'],
      crashedLastLaunch: '',
    });
    expect(state.batch).toMatchObject({ running: false, finished: true, captured: 3, current: '' });

    state = applyThumbnailBatch(state, { running: false, crashed: [], crashedLastLaunch: '' });
    expect(state.batch).toMatchObject({ finished: true, captured: 3, crashed: [] });
  });

  it('ignores a malformed push', () => {
    expect(applyThumbnailBatch(EMPTY_THUMBNAILS, null)).toBe(EMPTY_THUMBNAILS);
  });
});

describe('batchTargets', () => {
  const plugins = [
    { id: 'a', name: 'Amp', format: 'vst3' },
    { id: 'b', name: 'Box', format: 'vst3' },
    { id: 'c', name: 'Cab', format: 'legacy' },
  ] as never[];
  const pictured = applyThumbnailEvent(EMPTY_THUMBNAILS, {
    name: 'Amp',
    format: 'vst3',
    image: PNG,
  });

  it('takes the drawer plugins without a picture, or all of them', () => {
    expect(batchTargets(plugins, [], pictured, 'missing')).toEqual(['b', 'c']);
    expect(batchTargets(plugins, [], pictured, 'all')).toEqual(['a', 'b', 'c']);
  });

  it('leaves hidden plugins out', () => {
    expect(batchTargets(plugins, [{ name: 'Box', format: 'vst3' }], pictured, 'all')).toEqual([
      'a',
      'c',
    ]);
  });
});

describe('describeBatchOutcome', () => {
  it('says what was taken and what was not', () => {
    const base = EMPTY_THUMBNAILS.batch;
    expect(describeBatchOutcome({ ...base, captured: 1 })).toBe('1 picture taken.');
    expect(describeBatchOutcome({ ...base, captured: 3, failed: 2, stopped: true })).toBe(
      'Stopped. 3 pictures taken, 2 could not be captured.',
    );
  });
});

describe('pictureSize', () => {
  const dataUrl = (bytes: number[], type = 'image/jpeg') =>
    `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;
  // SOI, an APP0 segment, then a baseline frame header: 400 high, 600 wide.
  const jfif = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array<number>(14).fill(0)];
  const frame = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x90, 0x02, 0x58, 0x03];

  it('reads a JPEG frame header', () => {
    expect(pictureSize(dataUrl([...jfif, ...frame]))).toEqual({ width: 600, height: 400 });
  });

  it('reads past a metadata block larger than the first slice decoded', () => {
    const big = 20000;
    const app1 = [0xff, 0xe1, big >> 8, big & 0xff, ...new Array<number>(big - 2).fill(7)];
    expect(pictureSize(dataUrl([0xff, 0xd8, ...app1, ...frame]))).toEqual({
      width: 600,
      height: 400,
    });
  });

  it('reads a PNG header', () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
    const ihdr = [0x49, 0x48, 0x44, 0x52, 0, 0, 0x01, 0x2c, 0, 0, 0, 0xc8];
    expect(pictureSize(dataUrl([...png, ...ihdr], 'image/png'))).toEqual({
      width: 300,
      height: 200,
    });
  });

  it('gives null for anything else', () => {
    expect(pictureSize('data:image/jpeg;base64,AAAA')).toBeNull();
    expect(pictureSize(dataUrl([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
    expect(pictureSize(dataUrl([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(pictureSize('data:image/jpeg,not-base64')).toBeNull();
  });

  it('is kept beside the picture and goes with it', () => {
    const image = dataUrl([...jfif, ...frame]);
    const added = applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image });
    expect(thumbnailSizeFor(added, { name: 'Amp' })).toEqual({ width: 600, height: 400 });
    const removed = applyThumbnailEvent(added, { name: 'Amp', image: '' });
    expect(thumbnailSizeFor(removed, { name: 'Amp' })).toBeUndefined();
  });
});
