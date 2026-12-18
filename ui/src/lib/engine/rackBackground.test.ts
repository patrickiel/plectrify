import { describe, expect, it } from 'vitest';
import {
  BUILTIN_BACKGROUNDS,
  DEFAULT_BACKGROUND_DIM,
  LIVE_BACKGROUNDS,
  MAX_BACKGROUND_DIM,
  SPECTRUM_BANDS,
  backgroundName,
  isBackgroundChoice,
  normalizeBackgroundChoice,
  normalizeBackgroundBlur,
  normalizeBackgroundHue,
  DEFAULT_BACKGROUND_HUE,
  normalizeBackgroundDim,
  normalizeBackgroundFilter,
  normalizeCustomBackgrounds,
  normalizeRigBackground,
  normalizeSpectrumFrame,
  normalizePulseValue,
  pulseEnvelope,
  pulseTarget,
  PULSE_DECAY_MS,
  PULSE_DEPTH,
  PULSE_SENSITIVITY,
  resolveRackBackground,
  withoutCustom,
} from './rackBackground';

const ID = '0123456789abcdef';
const CUSTOM = {
  id: ID,
  image: `juce://juce.backend/backgrounds/${ID}.jpg?v=1`,
  preview: `juce://juce.backend/backgrounds/${ID}.preview.jpg?v=1`,
};

describe('background choices', () => {
  it('accepts every shipped id, none, and a custom id of the store’s shape', () => {
    for (const b of [...BUILTIN_BACKGROUNDS, ...LIVE_BACKGROUNDS]) {
      expect(isBackgroundChoice(b.id)).toBe(true);
    }
    expect(isBackgroundChoice('none')).toBe(true);
    expect(isBackgroundChoice(`custom:${ID}`)).toBe(true);
  });

  it('refuses unknown names and malformed custom ids', () => {
    expect(isBackgroundChoice('builtin:nope')).toBe(false);
    expect(isBackgroundChoice('live:nope')).toBe(false);
    expect(isBackgroundChoice('custom:../settings')).toBe(false);
    expect(isBackgroundChoice('stage.webp')).toBe(false);
    expect(isBackgroundChoice(3)).toBe(false);
  });

  it('reads an unknown global choice as none, and an unknown rig choice as unset', () => {
    expect(normalizeBackgroundChoice('builtin:gone')).toBe('none');
    expect(normalizeBackgroundChoice(undefined)).toBe('none');
    expect(normalizeRigBackground('builtin:gone')).toBeUndefined();
    expect(normalizeRigBackground('none')).toBe('none');
  });

  it('clamps the dim and defaults it when absent', () => {
    expect(normalizeBackgroundHue(undefined)).toBe(DEFAULT_BACKGROUND_HUE);
    expect(normalizeBackgroundHue(361.4)).toBe(1);
    expect(normalizeBackgroundHue(-30)).toBe(330);
    expect(normalizeBackgroundHue('x')).toBe(DEFAULT_BACKGROUND_HUE);
    expect(normalizeBackgroundBlur(undefined)).toBe(0);
    expect(normalizeBackgroundBlur(7.6)).toBe(8);
    expect(normalizeBackgroundBlur(99)).toBe(24);
    expect(normalizeBackgroundBlur(-3)).toBe(0);
    expect(normalizeBackgroundDim(undefined)).toBe(DEFAULT_BACKGROUND_DIM);
    expect(normalizeBackgroundDim('x')).toBe(DEFAULT_BACKGROUND_DIM);
    expect(normalizeBackgroundDim(2)).toBe(MAX_BACKGROUND_DIM);
    expect(normalizeBackgroundDim(-1)).toBe(0);
    expect(normalizeBackgroundDim(0)).toBe(0);
    expect(normalizeBackgroundDim(0.333)).toBe(0.33);
  });

  it('reads an unknown filter as none', () => {
    expect(normalizeBackgroundFilter('crt')).toBe('crt');
    expect(normalizeBackgroundFilter('sepia')).toBe('none');
  });
});

describe('resolveRackBackground', () => {
  it('uses the global choice when the rig has none of its own', () => {
    expect(resolveRackBackground(undefined, 'builtin:stage', [])).toEqual({
      kind: 'image',
      choice: 'builtin:stage',
      src: '/backgrounds/stage.webp',
    });
  });

  it('lets the rig override the global choice, including with none', () => {
    expect(resolveRackBackground('live:scope', 'builtin:stage', [])).toEqual({
      kind: 'live',
      choice: 'live:scope',
      effect: 'scope',
    });
    expect(resolveRackBackground('none', 'builtin:stage', [])).toEqual({ kind: 'none' });
  });

  it('draws a custom image by its served address, and nothing once it is gone', () => {
    expect(resolveRackBackground(undefined, `custom:${ID}`, [CUSTOM])).toEqual({
      kind: 'image',
      choice: `custom:${ID}`,
      src: CUSTOM.image,
    });
    expect(resolveRackBackground(`custom:${ID}`, 'builtin:stage', [])).toEqual({ kind: 'none' });
  });

  it('prefixes the bundle base for built-in pictures', () => {
    const resolved = resolveRackBackground(undefined, 'builtin:stage-red', [], './');
    expect(resolved.kind === 'image' && resolved.src).toBe('./backgrounds/stage-red.webp');
  });
});

describe('removed choices', () => {
  it('fall back to none', () => {
    for (const gone of [
      'builtin:neon',
      'builtin:aurora',
      'builtin:scope',
      'builtin:bokeh',
      'builtin:smoke',
      'builtin:crowd-sold-out',
      'builtin:tolex',
      'live:vu',
      'live:tunnel',
      'live:echo',
      'live:aurora',
    ]) {
      expect(normalizeBackgroundChoice(gone)).toBe('none');
    }
  });
});

describe('helpers', () => {
  it('names choices for menus', () => {
    expect(backgroundName(undefined)).toBe('Same as all rigs');
    expect(backgroundName('none')).toBe('None');
    expect(backgroundName('builtin:stage')).toBe('Stage');
    expect(backgroundName('live:equalizer')).toBe('Equalizer (live)');
    expect(backgroundName(`custom:${ID}`)).toBe('Your image');
  });

  it('turns only the removed image’s choice into none', () => {
    expect(withoutCustom(`custom:${ID}`, ID)).toBe('none');
    expect(withoutCustom('builtin:stage', ID)).toBe('builtin:stage');
  });

  it('sanitises a spectrum push to exactly the band count, as bytes', () => {
    const frame = normalizeSpectrumFrame({ bands: [300, -4, 12.6, 'x'], level: 128 });
    expect(frame?.bands).toHaveLength(SPECTRUM_BANDS);
    expect(frame?.bands.slice(0, 4)).toEqual([255, 0, 13, 0]);
    expect(frame?.level).toBe(128);
    expect(normalizeSpectrumFrame({ level: 3 })).toBeNull();
  });

  it('drops malformed image entries', () => {
    expect(
      normalizeCustomBackgrounds([CUSTOM, { id: 'nope', image: 'x' }, null, { id: ID }]),
    ).toEqual([CUSTOM]);
    expect(normalizeCustomBackgrounds([{ id: ID, image: 'a' }])).toEqual([
      { id: ID, image: 'a', preview: 'a' },
    ]);
  });
});

describe('pulse', () => {
  it('normalizes stored values into range and onto the step', () => {
    expect(normalizePulseValue(PULSE_DEPTH, undefined)).toBe(PULSE_DEPTH.fallback);
    expect(normalizePulseValue(PULSE_DEPTH, 'x')).toBe(PULSE_DEPTH.fallback);
    expect(normalizePulseValue(PULSE_DEPTH, 2)).toBe(PULSE_DEPTH.max);
    expect(normalizePulseValue(PULSE_DEPTH, 0.33)).toBe(0.35);
    expect(normalizePulseValue(PULSE_DECAY_MS, 5)).toBe(PULSE_DECAY_MS.min);
    expect(normalizePulseValue(PULSE_DECAY_MS, 234)).toBe(230);
    expect(normalizePulseValue(PULSE_SENSITIVITY, -1)).toBe(0);
  });

  it('starts higher up the level the less sensitive it is', () => {
    expect(pulseTarget(0.2, 0.5)).toBe(0);
    expect(pulseTarget(0.2, 1)).toBeGreaterThan(0);
    expect(pulseTarget(0.45, 0)).toBe(0);
    expect(pulseTarget(1, 0)).toBe(1);
    expect(pulseTarget(0.55, 0.5)).toBeCloseTo(0.5);
  });

  it('rises at once and falls most of the way in the decay time', () => {
    expect(pulseEnvelope(0.2, 0.9, 33, 100)).toBe(0.9);
    expect(pulseEnvelope(1, 0, 100, 100)).toBeCloseTo(Math.exp(-3));
    expect(pulseEnvelope(1, 0, 33, 1000)).toBeGreaterThan(0.9);
  });
});
