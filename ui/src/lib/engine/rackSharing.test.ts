import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { JuceEngine } from './JuceEngine';
import type { RackModule } from './types';

/** Just enough of the native bridge to push rack snapshots and value ticks at
    the engine, and to answer the file reads it makes while booting. */
function fakeBridge() {
  const listeners = new Map<string, Array<(data: unknown) => void>>();
  const backend = {
    addEventListener(id: string, fn: (data: unknown) => void) {
      listeners.set(id, [...(listeners.get(id) ?? []), fn]);
      return 0;
    },
    removeEventListener() {},
    emitEvent(id: string, payload: unknown) {
      const { requestId } = (payload ?? {}) as Record<string, string>;
      const reply = (event: string, data: unknown) =>
        queueMicrotask(() => listeners.get(event)?.forEach((fn) => fn(data)));
      if (id === 'readFile') reply('fileRead', { requestId, ok: false, text: '' });
      else if (id === 'writeFile') reply('fileWritten', { requestId, ok: true });
      else if (id === 'listFiles') reply('filesListed', { requestId, names: [], dirs: [] });
    },
  };
  (globalThis as { window?: unknown }).window = {
    __JUCE__: { backend, initialisationData: { platform: ['linux'], host: ['standalone'] } },
  };
  return (id: string, data: unknown) => listeners.get(id)?.forEach((fn) => fn(data));
}

const node = (id: string) => ({
  id,
  name: 'Amp',
  bypassed: false,
  availableParams: [
    { index: 0, name: 'Gain', defaultValue: 0.5 },
    { index: 1, name: 'Tone', defaultValue: 0.5 },
  ],
});

/** The page keeps the rack as raw state and redraws only objects that are not
    the ones it had: a tick for one module must leave every other module, and
    every other knob, the object it was. */
describe('rack rebuilds share what did not change', () => {
  let push: (id: string, data: unknown) => void;
  let engine: JuceEngine;
  let rack: RackModule[] = [];

  beforeEach(async () => {
    push = fakeBridge();
    engine = new JuceEngine();
    engine.subscribeRack((next) => (rack = next));
    // Let the boot (settings, session restore) finish against the fake root
    // first, so it neither races the pushes below nor outlives the bridge.
    await engine.settingsReady();
    await new Promise((resolve) => setTimeout(resolve, 50));
    push('rackChanged', [node('a'), node('b')]);
    for (const id of ['a', 'b']) {
      engine.addKnob(id, 0);
      engine.addKnob(id, 1);
    }
  });

  afterAll(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('a value tick replaces only the knob that moved', () => {
    const before = rack;
    push('paramValues', [{ id: 'a', params: [{ paramIndex: 0, value: 0.8, text: '8.0' }] }]);

    expect(rack).not.toBe(before);
    expect(rack[0].params[0]).toMatchObject({ value: 0.8, text: '8.0' });
    expect(rack[0].params[1]).toBe(before[0].params[1]);
    expect(rack[0].availableParams).toBe(before[0].availableParams);
    expect(rack[1]).toBe(before[1]);
  });

  it('a drag on one module leaves the other untouched', () => {
    const before = rack;
    engine.setParam('b', 1, 0.25);

    expect(rack[1].params[1].value).toBe(0.25);
    expect(rack[0]).toBe(before[0]);
  });

  it('a snapshot that changes nothing keeps the whole rack', () => {
    const before = rack;
    // Fresh objects from the bridge, equal to what is already there.
    push('rackChanged', [node('a'), node('b')]);
    expect(rack).toBe(before);
  });

  it('a structural change still lands, and keeps the modules it did not touch', () => {
    const before = rack;
    push('rackChanged', [node('b'), node('a'), node('c')]);

    expect(rack.map((m) => m.id)).toEqual(['b', 'a', 'c']);
    expect(rack[0]).toBe(before[1]);
    expect(rack[1]).toBe(before[0]);
    expect(rack[2].params).toEqual([]);
  });
});
