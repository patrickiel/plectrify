<script lang="ts">
  import {
    MODULE_ICONS,
    MODULE_STYLE_VARIANTS,
    MODULE_TEXTURES,
    type LookChange,
    type ModulePicture,
    type ModuleStyleVariant,
    type ModuleTexture,
  } from '../../lib/engine/moduleAppearance';
  import { MODULE_GLYPHS } from '../../lib/components/icons/moduleGlyphs';
  import ModuleGlyph from '../../lib/components/icons/ModuleGlyph.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';

  /**
   * The look pickers — colour, style, icon, texture and, where asked for, the
   * picture choice — for anything that wears a module card's look: the card's
   * own Appearance page and a patch tile's Look popover (issue #91). One
   * component so the two cannot drift when a picker changes.
   *
   * It knows nothing about modules or patches. It shows the saved look, reports
   * a pick as a `LookChange` (`null` = back to the default), and reports what
   * is being *hovered* the same way, so the owner can wear the option before it
   * is chosen — a choice judged on the real card or tile rather than on a 24px
   * chip. Keyboard gets the same from each option's focus/blur.
   *
   * Picks do not close anything: the look has several dimensions, and setting
   * one is usually the start of setting another. The owner decides when its
   * panel closes, and must drop the preview then — the option under the
   * pointer unmounts with the panel, so its pointerleave never arrives.
   */
  interface Props {
    /** The saved look the options highlight. A `null` field (a patch asking
        for the default outright) highlights the same "none" option as an
        absent one. */
    look: LookChange;
    /** Commit one dimension. */
    onPick: (change: LookChange) => void;
    /** The option currently hovered or focused, one field per dimension;
        `{}` when nothing is. Called with the whole preview on every change. */
    onPreview: (preview: LookChange) => void;
    /** Offer the Show / Hide picture choice too. The card keeps it as a switch
        on its own menu, beside the Settings override that can disable it. */
    withPicture?: boolean;
    /** What is being styled, for the radio groups' labels: "Module colour". */
    subject?: string;
  }

  let { look, onPick, onPreview, withPicture = false, subject = 'Module' }: Props = $props();

  // A small, deliberately distinguishable palette of accent colours. Kept short
  // so choices stay visually distinct; `null` clears the tint. These values are
  // persisted per module and per patch, so they are stored as-is and tuned for
  // the dark panel; the light theme clamps their lightness at render time (see
  // ModuleCard's .module-tinted and PatchTile's .tile-tinted).
  const PALETTE: Array<{ name: string; value: string }> = [
    { name: 'Red', value: '#ef4444' },
    { name: 'Orange', value: '#f97316' },
    { name: 'Amber', value: '#f59e0b' },
    { name: 'Green', value: '#22c55e' },
    { name: 'Teal', value: '#14b8a6' },
    { name: 'Blue', value: '#3b82f6' },
    { name: 'Violet', value: '#8b5cf6' },
    { name: 'Pink', value: '#ec4899' },
  ];
  const VARIANT_LABELS: Record<ModuleStyleVariant, string> = {
    subtle: 'Subtle',
    bold: 'Bold',
    outline: 'Outline',
  };
  const TEXTURE_LABELS: Record<ModuleTexture, string> = {
    metal: 'Metal',
    tolex: 'Tolex',
    carbon: 'Carbon',
  };
  const PICTURE_LABELS: Record<ModulePicture, string> = {
    show: 'Show',
    hide: 'Hide',
  };

  // The saved (not previewed) selection each section highlights.
  const currentVariant = $derived(look.styleVariant ?? 'subtle');
  const currentPicture = $derived(look.picture ?? 'show');
  // A colour picked freely rather than from the palette lights the custom well.
  const customColorActive = $derived(!!look.color && !PALETTE.some((c) => c.value === look.color));

  let preview: LookChange = {};

  /** Hover (or focus) one option of one dimension; `undefined` ends that
      dimension's preview. */
  function hover<K extends keyof LookChange>(key: K, value: LookChange[K]) {
    const next = { ...preview };
    if (value === undefined) delete next[key];
    else next[key] = value;
    preview = next;
    onPreview(next);
  }

  /** The four handlers every option carries, so each one reads as what it
      previews. */
  function previews<K extends keyof LookChange>(key: K, value: LookChange[K]) {
    return {
      onpointerenter: () => hover(key, value),
      onpointerleave: () => hover(key, undefined),
      onfocus: () => hover(key, value),
      onblur: () => hover(key, undefined),
    };
  }

  // `subtle` and `show` are the defaults, so picking one is picking the
  // default: null, never the id, keeps a module's document what it always was
  // (neither is ever persisted on a module) and lets a patch store it as the
  // default by name.
  function variantChange(v: ModuleStyleVariant): ModuleStyleVariant | null {
    return v === 'subtle' ? null : v;
  }
  function pictureChange(p: ModulePicture): ModulePicture | null {
    return p === 'show' ? null : p;
  }
</script>

<div class="look-picker">
  <section>
    <h4 class="style-heading">Colour</h4>
    <div class="color-palette" role="radiogroup" aria-label="{subject} colour">
      {#each PALETTE as c (c.value)}
        <button
          class={['swatch', { 'swatch-selected': look.color === c.value }]}
          style={`--swatch:${c.value}`}
          onclick={() => onPick({ color: c.value })}
          {...previews('color', c.value)}
          aria-label={c.name}
          {@attach tooltip(c.name)}
          role="radio"
          aria-checked={look.color === c.value}
        ></button>
      {/each}
      <!-- Free pick, styled as a ninth swatch. The native dialog previews live
           via `input` and commits once on `change`, so a drag around the wheel
           is one persisted edit. -->
      <input
        type="color"
        class={['swatch swatch-custom', { 'swatch-selected': customColorActive }]}
        value={look.color ?? '#14b8a6'}
        oninput={(e) => hover('color', e.currentTarget.value)}
        onchange={(e) => {
          hover('color', undefined);
          onPick({ color: e.currentTarget.value });
        }}
        aria-label="Custom colour"
        {@attach tooltip('Custom colour')}
      />
      <button
        class={['swatch swatch-none', { 'swatch-selected': !look.color }]}
        onclick={() => onPick({ color: null })}
        {...previews('color', null)}
        aria-label="No colour"
        {@attach tooltip('No colour')}
        role="radio"
        aria-checked={!look.color}
      ></button>
    </div>
  </section>
  <section>
    <h4 class="style-heading">Style</h4>
    <div class="option-row" role="radiogroup" aria-label="{subject} style">
      {#each MODULE_STYLE_VARIANTS as v (v)}
        <button
          class={['option-pill', { 'option-selected': currentVariant === v }]}
          onclick={() => onPick({ styleVariant: variantChange(v) })}
          {...previews('styleVariant', variantChange(v))}
          role="radio"
          aria-checked={currentVariant === v}>{VARIANT_LABELS[v]}</button
        >
      {/each}
    </div>
  </section>
  <section>
    <h4 class="style-heading">Icon</h4>
    <div class="icon-grid" role="radiogroup" aria-label="{subject} icon">
      {#each MODULE_ICONS as ic (ic)}
        <button
          class={['icon-cell', { 'option-selected': look.icon === ic }]}
          onclick={() => onPick({ icon: ic })}
          {...previews('icon', ic)}
          aria-label={MODULE_GLYPHS[ic].label}
          {@attach tooltip(MODULE_GLYPHS[ic].label)}
          role="radio"
          aria-checked={look.icon === ic}
        >
          <ModuleGlyph icon={ic} size={20} />
        </button>
      {/each}
      <button
        class={['icon-cell option-none', { 'option-selected': !look.icon }]}
        onclick={() => onPick({ icon: null })}
        {...previews('icon', null)}
        aria-label="No icon"
        {@attach tooltip('No icon')}
        role="radio"
        aria-checked={!look.icon}
      ></button>
    </div>
  </section>
  <section>
    <h4 class="style-heading">Texture</h4>
    <div class="option-row" role="radiogroup" aria-label="{subject} texture">
      {#each MODULE_TEXTURES as t (t)}
        <!-- Each chip wears the real texture class (global, in app.css), so
             it is its own preview on the panel background. -->
        <button
          class={[`texture-chip texture-${t}`, { 'option-selected': look.texture === t }]}
          onclick={() => onPick({ texture: t })}
          {...previews('texture', t)}
          aria-label={TEXTURE_LABELS[t]}
          {@attach tooltip(TEXTURE_LABELS[t])}
          role="radio"
          aria-checked={look.texture === t}
        ></button>
      {/each}
      <button
        class={['texture-chip option-none', { 'option-selected': !look.texture }]}
        onclick={() => onPick({ texture: null })}
        {...previews('texture', null)}
        aria-label="No texture"
        {@attach tooltip('No texture')}
        role="radio"
        aria-checked={!look.texture}
      ></button>
    </div>
  </section>
  {#if withPicture}
    <section>
      <h4 class="style-heading">Picture</h4>
      <div class="option-row" role="radiogroup" aria-label="{subject} picture">
        {#each ['show', 'hide'] as const as p (p)}
          <button
            class={['option-pill', { 'option-selected': currentPicture === p }]}
            onclick={() => onPick({ picture: pictureChange(p) })}
            {...previews('picture', pictureChange(p))}
            role="radio"
            aria-checked={currentPicture === p}>{PICTURE_LABELS[p]}</button
          >
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  /* The pickers, one under the other. No rule down the left and no indent:
     the page is the group, and its own edge is the panel's. Every rule here
     lives in a panel portaled to <body>, so the card's --dock-radius is out of
     scope; each carries the same literal fallback. */
  .look-picker {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .style-heading {
    margin: 0 0 6px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.8px;
    color: var(--color-muted);
    text-transform: uppercase;
  }

  .color-palette {
    display: grid;
    grid-template-columns: repeat(5, auto);
    gap: 8px;
  }
  .swatch {
    width: 24px;
    height: 24px;
    border: 2px solid transparent;
    border-radius: var(--dock-radius, 8px);
    background: var(--swatch);
    box-shadow: inset 0 1px 2px color-mix(in srgb, var(--color-void) 40%, transparent);
    cursor: pointer;
    transition: transform 0.15s ease;
  }
  .swatch:hover {
    transform: scale(1.15);
  }
  .swatch-selected {
    border-color: var(--color-ink);
    box-shadow: 0 0 10px color-mix(in srgb, var(--swatch, var(--color-ink)) 55%, transparent);
  }

  /* The "clear colour" swatch: a hollow circle with a diagonal slash. */
  .swatch-none {
    background:
      linear-gradient(
        to top left,
        transparent calc(50% - 1px),
        color-mix(in srgb, var(--color-danger) 80%, transparent) calc(50% - 1px),
        color-mix(in srgb, var(--color-danger) 80%, transparent) calc(50% + 1px),
        transparent calc(50% + 1px)
      ),
      color-mix(in srgb, var(--color-ink) 8%, transparent);
    border-color: color-mix(in srgb, var(--color-ink) 25%, transparent);
  }
  .swatch-none.swatch-selected {
    border-color: var(--color-ink);
  }

  /* The custom-colour well: a native colour input dressed as a ninth swatch,
     ringed by a colour wheel so it reads as "any colour" next to the fixed
     eight. The inner webkit swatch shows the current value. */
  .swatch-custom {
    appearance: none;
    padding: 3px;
    background: conic-gradient(
      #ef4444,
      #f59e0b,
      #22c55e,
      #14b8a6,
      #3b82f6,
      #8b5cf6,
      #ec4899,
      #ef4444
    );
    cursor: pointer;
  }
  .swatch-custom::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .swatch-custom::-webkit-color-swatch {
    border: none;
    border-radius: 3px;
  }

  .option-row {
    display: flex;
    gap: 6px;
  }
  .option-pill {
    flex: 1;
    padding: 4px 0;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-muted);
    border: 1px solid color-mix(in srgb, var(--color-ink) 12%, transparent);
    border-radius: var(--dock-radius, 8px);
    cursor: pointer;
    transition:
      border-color 0.15s ease,
      color 0.15s ease;
  }
  .icon-grid {
    display: grid;
    grid-template-columns: repeat(5, auto);
    gap: 6px;
  }
  .icon-cell {
    display: inline-flex;
    width: 34px;
    height: 34px;
    align-items: center;
    justify-content: center;
    color: var(--color-muted);
    border: 1px solid color-mix(in srgb, var(--color-ink) 12%, transparent);
    border-radius: var(--dock-radius, 8px);
    cursor: pointer;
    transition:
      border-color 0.15s ease,
      color 0.15s ease;
  }
  /* Texture chips carry the real texture classes, so each chip is its own
     preview on the panel background. */
  .texture-chip {
    flex: 1;
    height: 26px;
    background-color: color-mix(in srgb, var(--color-ink) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-ink) 12%, transparent);
    border-radius: var(--dock-radius, 8px);
    cursor: pointer;
    transition: border-color 0.15s ease;
  }
  .option-pill:hover,
  .icon-cell:hover,
  .texture-chip:hover {
    color: var(--color-ink);
    border-color: color-mix(in srgb, var(--color-ink) 35%, transparent);
  }
  /* The "clear" cell shared by the icon and texture rows: the same diagonal
     slash as the no-colour swatch. */
  .option-none {
    background:
      linear-gradient(
        to top left,
        transparent calc(50% - 1px),
        color-mix(in srgb, var(--color-danger) 80%, transparent) calc(50% - 1px),
        color-mix(in srgb, var(--color-danger) 80%, transparent) calc(50% + 1px),
        transparent calc(50% + 1px)
      ),
      color-mix(in srgb, var(--color-ink) 8%, transparent);
  }
  .option-selected {
    color: var(--color-ink);
    border-color: var(--color-ink);
  }
</style>
