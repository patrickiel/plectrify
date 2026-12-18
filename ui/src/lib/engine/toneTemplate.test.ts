import { describe, expect, it } from 'vitest';
import { knobsFromTemplate, matchesToneTemplate } from './toneTemplate';
import type { KnobDef, MidiTrigger } from './types';

const TEMPLATE: KnobDef[] = [
  { paramIndex: 1, label: 'Input', pos: 0 },
  { paramIndex: 3, label: 'Bass', pos: 2 },
  { paramIndex: 6, label: 'Output', pos: 4 },
];
const VALUES = [
  { paramIndex: 1, value: 0.5 },
  { paramIndex: 3, value: 0.25 },
  { paramIndex: 6, value: 0.75 },
];

/** The module exactly as the template would make it, in a different order. */
const live = () => [
  { paramIndex: 6, label: 'Output', pos: 4, value: 0.75 },
  { paramIndex: 1, label: 'Input', pos: 0, value: 0.5 },
  { paramIndex: 3, label: 'Bass', pos: 2, value: 0.25 },
];

describe('matchesToneTemplate', () => {
  it('matches the template it was set from, in any order', () => {
    expect(matchesToneTemplate(live(), TEMPLATE, VALUES)).toBe(true);
  });

  it('ignores the float noise of a value round-tripped through a plugin', () => {
    const knobs = live();
    knobs[0].value = 0.75 + 1e-5;
    expect(matchesToneTemplate(knobs, TEMPLATE, VALUES)).toBe(true);
  });

  it('differs once a knob has been turned', () => {
    const knobs = live();
    knobs[2].value = 0.3;
    expect(matchesToneTemplate(knobs, TEMPLATE, VALUES)).toBe(false);
  });

  it('differs when a knob is moved, renamed, removed or added', () => {
    const moved = live();
    moved[0].pos = 6;
    expect(matchesToneTemplate(moved, TEMPLATE, VALUES)).toBe(false);

    const renamed = live();
    renamed[1].label = 'Gain';
    expect(matchesToneTemplate(renamed, TEMPLATE, VALUES)).toBe(false);

    expect(matchesToneTemplate(live().slice(1), TEMPLATE, VALUES)).toBe(false);

    const added = [...live(), { paramIndex: 4, label: 'Middle', pos: 6, value: 0.5 }];
    expect(matchesToneTemplate(added, TEMPLATE, VALUES)).toBe(false);
  });

  it('differs when the module carries a meter the template does not', () => {
    const knobs = [...live(), { paramIndex: 9, label: 'Level', pos: 6, value: 0, isMeter: true }];
    expect(matchesToneTemplate(knobs, TEMPLATE, VALUES)).toBe(false);
  });

  it('compares layout alone for a template that holds no values', () => {
    const knobs = live();
    knobs[0].value = 0.1;
    expect(matchesToneTemplate(knobs, TEMPLATE, [])).toBe(true);
  });
});

describe('knobsFromTemplate', () => {
  let n = 0;
  const newId = () => `new-${++n}`;

  it("is the template's knobs in the template's cells", () => {
    n = 0;
    expect(knobsFromTemplate(TEMPLATE, [], newId)).toEqual([
      { knobId: 'new-1', paramIndex: 1, label: 'Input', pos: 0 },
      { knobId: 'new-2', paramIndex: 3, label: 'Bass', pos: 2 },
      { knobId: 'new-3', paramIndex: 6, label: 'Output', pos: 4 },
    ]);
  });

  it('keeps the id and learned MIDI of a knob already on the same parameter', () => {
    n = 0;
    const cc: MidiTrigger = { type: 'cc', channel: 1, number: 7 };
    const current = [
      { knobId: 'k-out', paramIndex: 6, midi: cc },
      { knobId: 'k-mid', paramIndex: 4 },
    ];
    const knobs = knobsFromTemplate(TEMPLATE, current, newId);
    expect(knobs.find((k) => k.paramIndex === 6)).toEqual({
      knobId: 'k-out',
      paramIndex: 6,
      label: 'Output',
      pos: 4,
      midi: cc,
    });
    // The knob the template has no place for is gone, its id unused.
    expect(knobs.map((k) => k.knobId)).not.toContain('k-mid');
  });

  it('lends each existing knob once, and never a meter', () => {
    n = 0;
    const current = [
      { knobId: 'meter', paramIndex: 1, isMeter: true },
      { knobId: 'a', paramIndex: 1 },
    ];
    const doubled: KnobDef[] = [
      { paramIndex: 1, label: 'Input', pos: 0 },
      { paramIndex: 1, label: 'Input again', pos: 1 },
    ];
    expect(knobsFromTemplate(doubled, current, newId).map((k) => k.knobId)).toEqual(['a', 'new-1']);
  });

  it('places a template knob that lost its cell', () => {
    n = 0;
    const knobs = knobsFromTemplate([{ paramIndex: 1, label: 'Input' }], [], newId);
    expect(knobs[0].pos).toBe(0);
  });
});
