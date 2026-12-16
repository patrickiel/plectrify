import { describe, expect, it } from 'vitest';
import { pluginIdentityKey } from './patches';
import {
  applyThumbnailBatch,
  batchTargets,
  describeBatchOutcome,
  applyThumbnailEvent,
  applyThumbnailStatus,
  describeThumbnailFailure,
  EMPTY_THUMBNAILS,
  drawerPictureFor,
  pictureCopyFor,
  pluginPictureFor,
  thumbnailFor,
  thumbnailSizeFor,
  thumbnailStatusFor,
} from './pluginThumbnails';

const IMAGE = 'juce://juce.backend/plugin-thumbnails/vst3-0123456789abcdef.jpg?v=1';

describe('applyThumbnailEvent', () => {
  it('adds a picture under the plugin identity', () => {
    const state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'vst3',
      image: IMAGE,
    });
    expect(thumbnailFor(state, { name: 'Amp', format: 'vst3' })).toBe(IMAGE);
    expect(thumbnailFor(state, { name: 'Amp' })).toBe(IMAGE);
    expect(thumbnailFor(state, { name: 'Amp', format: 'legacy' })).toBeUndefined();
  });

  it('keeps the two formats of one name apart', () => {
    let state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'legacy',
      image: IMAGE,
    });
    state = applyThumbnailEvent(state, { name: 'Amp', format: 'vst3', image: `${IMAGE}B` });
    expect(thumbnailFor(state, { name: 'Amp', format: 'legacy' })).toBe(IMAGE);
    expect(thumbnailFor(state, { name: 'Amp', format: 'vst3' })).toBe(`${IMAGE}B`);
  });

  it('removes a picture when the event carries none', () => {
    const added = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'vst3',
      image: IMAGE,
    });
    const removed = applyThumbnailEvent(added, { name: 'Amp', format: 'vst3', image: '' });
    expect(thumbnailFor(removed, { name: 'Amp' })).toBeUndefined();
  });

  it('leaves the state alone for malformed events', () => {
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, null)).toBe(EMPTY_THUMBNAILS);
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: '', image: IMAGE })).toBe(
      EMPTY_THUMBNAILS,
    );
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: '' })).toBe(
      EMPTY_THUMBNAILS,
    );
    expect(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: 42 })).toBe(
      EMPTY_THUMBNAILS,
    );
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
    image: IMAGE,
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

describe('picture sizes', () => {
  it('are kept beside the picture and go with it', () => {
    const added = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      image: 'juce://juce.backend/plugin-thumbnails/a.jpg',
      width: 600,
      height: 400,
    });
    expect(thumbnailSizeFor(added, { name: 'Amp' })).toEqual({ width: 600, height: 400 });
    const removed = applyThumbnailEvent(added, { name: 'Amp', image: '' });
    expect(thumbnailSizeFor(removed, { name: 'Amp' })).toBeUndefined();
  });

  it('are left out when the engine sends none, or nonsense', () => {
    const image = 'juce://juce.backend/plugin-thumbnails/a.jpg';
    expect(
      thumbnailSizeFor(applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image }), {
        name: 'Amp',
      }),
    ).toBeUndefined();
    const zero = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      image,
      width: 0,
      height: 400,
    });
    expect(thumbnailSizeFor(zero, { name: 'Amp' })).toBeUndefined();
  });
});

describe('drawerPictureFor', () => {
  const full = 'juce://juce.backend/plugin-thumbnails/a.jpg';
  const copy = (height: number) => ({
    height,
    image: `juce://juce.backend/plugin-thumbnails/a.h${height}.jpg`,
  });
  const state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
    name: 'Amp',
    image: full,
    copies: [copy(160), copy(48), { height: 96 }, copy(96), { height: -1, image: full }],
  });

  it('keeps the well-formed copies, shortest first', () => {
    expect(state.copies.get(pluginIdentityKey('Amp', 'vst3'))?.map((c) => c.height)).toEqual([
      48, 96, 160,
    ]);
  });

  it('picks the shortest copy tall enough', () => {
    expect(drawerPictureFor(state, { name: 'Amp' }, 20)).toBe(copy(48).image);
    expect(drawerPictureFor(state, { name: 'Amp' }, 48)).toBe(copy(48).image);
    expect(drawerPictureFor(state, { name: 'Amp' }, 97)).toBe(copy(160).image);
  });

  it('falls back to the picture past the tallest copy, or with none', () => {
    expect(drawerPictureFor(state, { name: 'Amp' }, 300)).toBe(full);
    const plain = applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: full });
    expect(drawerPictureFor(plain, { name: 'Amp' }, 20)).toBe(full);
    expect(drawerPictureFor(state, { name: 'Other' }, 20)).toBeUndefined();
  });

  it('drops the copies with the picture', () => {
    const removed = applyThumbnailEvent(state, { name: 'Amp', image: '' });
    expect(removed.copies.size).toBe(0);
  });
});

describe('pluginPictureFor', () => {
  const full = 'juce://juce.backend/plugin-thumbnails/a.jpg';
  const small = 'juce://juce.backend/plugin-thumbnails/a.h96.jpg';

  it('gathers the picture, its size and its copies for a module card', () => {
    const state = applyThumbnailEvent(EMPTY_THUMBNAILS, {
      name: 'Amp',
      format: 'legacy',
      image: full,
      width: 600,
      height: 400,
      copies: [{ height: 96, image: small }],
    });
    const picture = pluginPictureFor(state, { name: 'Amp', format: 'legacy' });
    expect(picture).toEqual({
      image: full,
      size: { width: 600, height: 400 },
      copies: [{ height: 96, image: small }],
    });
    expect(pictureCopyFor(picture!, 90)).toBe(small);
    expect(pictureCopyFor(picture!, 200)).toBe(full);
    expect(pluginPictureFor(state, { name: 'Amp' })).toBeUndefined();
  });

  it('is a bare picture when the engine sent no size or copies', () => {
    const state = applyThumbnailEvent(EMPTY_THUMBNAILS, { name: 'Amp', image: full });
    expect(pluginPictureFor(state, { name: 'Amp' })).toEqual({
      image: full,
      size: undefined,
      copies: [],
    });
  });
});
