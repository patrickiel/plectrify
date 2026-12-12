/** Returns `next` with every part that equals the matching part of `prev`
    replaced by `prev`'s own object, and `prev` itself when the two are equal
    throughout.

    The page keeps engine-pushed state as `$state.raw` and lets Svelte compare
    it by identity: a keyed `{#each}` item, or a component prop, whose object is
    the same as last time is not touched. So an engine snapshot rebuilt from
    scratch would redraw everything, while one shared this way redraws only
    what changed: one knob's value moving re-renders that knob, not every
    module in the rack.

    Plain data only. Arrays are matched by index and plain objects by key;
    anything else (numbers, strings, functions, class instances) is compared
    with `Object.is`. Neither argument is modified. */
export function shareStructure<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;

  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length;
    const out = next.map((item: unknown, i) => {
      const shared = shareStructure(prev[i], item);
      if (!Object.is(shared, prev[i])) same = false;
      return shared;
    });
    return (same ? prev : out) as T;
  }

  if (isPlainObject(prev) && isPlainObject(next)) {
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      const shared = shareStructure(prev[key], next[key]);
      out[key] = shared;
      if (!Object.is(shared, prev[key]) || !Object.hasOwn(prev, key)) same = false;
    }
    return (same ? prev : out) as T;
  }

  return next;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}
