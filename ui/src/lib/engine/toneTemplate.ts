/**
 * The tone template against a live module: whether the module still matches
 * it, and what putting it back looks like. The template itself is
 * `AppSettings.tone3000TemplateKnobs` / `tone3000TemplateValues`, set from a
 * NAM module by "Save as my starting knobs"; this is the other direction, the
 * patch menu's "Reset to my starting knobs" (issue #105).
 *
 * Pure, and shared by both engines (which apply the reset) and the rack (which
 * offers the row only when there is something to reset).
 */

import { knobSignature, normalizePositions, type SignableKnob } from './knobLayout';
import type { KnobDef, MidiTrigger, TemplateParamValue } from './types';

/** How far a live value may sit from the template's and still count as the
    same setting. A value written to a plugin comes back through its own
    float conversion, so exact equality would offer the reset again right
    after it ran; any turn of a knob a player could hear moves it further. */
export const TEMPLATE_VALUE_TOLERANCE = 1e-3;

/** Whether a module's knobs are the template's: the same layout (parameters,
    labels, cells, and no extra meters) and, for every parameter the template
    holds a value for, the same setting. A template value whose parameter the
    module maps no knob for cannot be read here, so it is not held against it —
    the layout has already said the two differ in that case. */
export function matchesToneTemplate(
  knobs: readonly (SignableKnob & { value: number })[],
  templateKnobs: readonly KnobDef[],
  templateValues: readonly TemplateParamValue[],
): boolean {
  if (knobSignature([...knobs]) !== knobSignature(normalizePositions([...templateKnobs]))) {
    return false;
  }
  return templateValues.every((t) => {
    const live = knobs.find((k) => k.paramIndex === t.paramIndex && !k.isMeter);
    return !live || Math.abs(live.value - t.value) <= TEMPLATE_VALUE_TOLERANCE;
  });
}

/** One knob of the reset mapping. */
export interface TemplateKnob {
  knobId: string;
  paramIndex: number;
  label: string;
  pos: number;
  midi?: MidiTrigger;
}

/** The template's knobs as a module's mapping. A knob the module already has
    on the same parameter lends its id and its learned MIDI trigger to the
    template's knob there: the template carries neither, and a footswitch the
    player wired up is the rig's, not something a knob reset should cost them.
    Each existing knob lends itself once, in order; the rest get `newId()`. */
export function knobsFromTemplate(
  templateKnobs: readonly KnobDef[],
  current: readonly { knobId: string; paramIndex: number; isMeter?: boolean; midi?: MidiTrigger }[],
  newId: () => string,
): TemplateKnob[] {
  const unused = current.filter((k) => !k.isMeter);
  return normalizePositions([...templateKnobs]).map((t) => {
    const at = unused.findIndex((k) => k.paramIndex === t.paramIndex);
    const lent = at >= 0 ? unused.splice(at, 1)[0] : undefined;
    return {
      knobId: lent?.knobId ?? newId(),
      paramIndex: t.paramIndex,
      label: t.label,
      pos: t.pos!,
      ...(lent?.midi ? { midi: lent.midi } : {}),
    };
  });
}
