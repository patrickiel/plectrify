<!--
  @component
  The Favourites tab's order, floated over the list's top-right corner
  (ModuleDrawer). Folded to one small icon showing the order in use, so it
  covers next to nothing of the tiles underneath; hovering it, focusing it
  from the keyboard or tapping it unfolds it into all three, named, a little
  larger, and a choice folds it again. The grip in use is what says the tiles
  can be dragged, and Custom's tooltip says how, so there is no separate hint.
-->
<script lang="ts">
  import {
    ClockCounterClockwiseIcon,
    DotsSixVerticalIcon,
    SortAscendingIcon,
  } from 'phosphor-svelte';
  import type { FavoritesSort } from '../../lib/engine/types';
  import { tooltip } from '../../lib/components/tooltip.svelte';

  interface Props {
    value: FavoritesSort;
    onSelect: (sort: FavoritesSort) => void;
  }

  let { value, onSelect }: Props = $props();

  const OPTIONS = [
    { value: 'name', label: 'A–Z', tip: 'By name', icon: SortAscendingIcon },
    {
      value: 'starred',
      label: 'Recent',
      tip: 'Most recently starred first',
      icon: ClockCounterClockwiseIcon,
    },
    {
      value: 'custom',
      label: 'Custom',
      tip: 'Your own order: drag tiles to arrange',
      icon: DotsSixVerticalIcon,
    },
  ] as const;

  let open = $state(false);

  function choose(sort: FavoritesSort) {
    // A tap on the folded button is the touch way to unfold it.
    if (!open) {
      open = true;
      return;
    }
    if (sort !== value) onSelect(sort);
    open = false;
  }

  function leaveFocus(e: FocusEvent) {
    const to = e.relatedTarget as Node | null;
    if (!to || !(e.currentTarget as HTMLElement).contains(to)) open = false;
  }
</script>

<div
  class={['order-switch', open && 'open']}
  role="group"
  aria-label="Favourites order"
  onpointerenter={(e) => {
    if (e.pointerType !== 'touch') open = true;
  }}
  onpointerleave={() => (open = false)}
  onfocusin={(e) => {
    if ((e.target as HTMLElement).matches(':focus-visible')) open = true;
  }}
  onfocusout={leaveFocus}
>
  {#each OPTIONS as option (option.value)}
    {@const on = option.value === value}
    <button
      type="button"
      class={['order-option', on && 'on']}
      aria-pressed={on}
      tabindex={on || open ? 0 : -1}
      onclick={() => choose(option.value)}
      {@attach tooltip(option.tip, { placement: 'bottom' })}
    >
      <option.icon size={14} weight="bold" aria-hidden="true" />
      <span class="order-label">{option.label}</span>
    </button>
  {/each}
</div>

<style>
  /* Folded it is a 24px square; unfolded, a 30px pill of named choices.
     Every size change is a transition, so it opens rather than swaps. */
  .order-switch {
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    display: flex;
    align-items: center;
    padding: 2px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--color-chrome-solid) 90%, transparent);
    box-shadow:
      inset 0 0 0 1px var(--edge-hair),
      0 3px 10px rgb(0 0 0 / 0.35);
    transition:
      padding 180ms var(--ease),
      border-radius 180ms var(--ease),
      box-shadow 180ms var(--ease);
  }
  .order-switch.open {
    padding: 3px;
    border-radius: 10px;
    box-shadow:
      inset 0 0 0 1px var(--edge),
      0 8px 24px rgb(0 0 0 / 0.5);
  }
  .order-option {
    display: inline-flex;
    height: 20px;
    max-width: 0;
    flex: none;
    align-items: center;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-quiet);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    opacity: 0;
    cursor: pointer;
    transition:
      max-width 200ms var(--ease),
      height 180ms var(--ease),
      padding 180ms var(--ease),
      margin 180ms var(--ease),
      opacity 140ms ease,
      background-color 120ms ease,
      color 120ms ease;
  }
  /* The order in use is the folded button. */
  .order-option.on {
    min-width: 20px;
    max-width: 20px;
    justify-content: center;
    color: var(--color-ink);
    opacity: 1;
  }
  .open .order-option {
    height: 24px;
    max-width: 7rem;
    padding: 0 10px 0 8px;
    opacity: 1;
  }
  /* Spacing only between choices that show: a gap on the folded row would
     still be laid out beside the hidden ones and push the icon off centre. */
  .open .order-option + .order-option {
    margin-left: 2px;
  }
  .order-label {
    max-width: 0;
    overflow: hidden;
    opacity: 0;
    transition:
      max-width 200ms var(--ease),
      margin 200ms var(--ease),
      opacity 140ms ease;
  }
  .open .order-label {
    max-width: 5rem;
    margin-left: 6px;
    opacity: 1;
  }
  .order-option:hover {
    background: var(--fill-hover);
    color: var(--color-ink);
  }
  /* Unfolded, the one in use is marked; folded, it is simply the button. */
  .open .order-option.on {
    background: var(--fill-on);
    box-shadow: inset 0 0 0 1px var(--edge);
  }
  .order-option:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-in);
  }
  @media (prefers-reduced-motion: reduce) {
    .order-switch,
    .order-option,
    .order-label {
      transition: none;
    }
  }
</style>
