<script lang="ts">
  import {
    CaretDownIcon,
    CheckIcon,
    DotsNineIcon,
    GridNineIcon,
    SquareIcon,
    SquaresFourIcon,
  } from 'phosphor-svelte';
  import Button from '../../lib/components/Button.svelte';
  import Popover from '../../lib/components/Popover.svelte';
  import type { DrawerPluginSize } from '../../lib/engine/types';
  import type { DrawerFormatFilter } from './drawerTree';

  /**
   * The drawer's View menu: how large the drawer draws its pictures, and which
   * plugin files it lists — one button in the header instead of a row of size
   * icons beside a format toggle. Neither is something a player changes every
   * minute, and the two side by side crowded the one row that has to hold the
   * TONE3000 entry, the filter and Rescan as well.
   *
   * The size acts on the whole drawer (`AppSettings.drawerPluginSize`): the
   * Plugins section's chips or tiles, and the plugin picture on patch tiles.
   * The button carries the current size's icon, so the state reads without
   * opening it. The type filter narrows the Plugins section only, and is
   * offered only when there is more than one type to show. The older format is
   * labelled by its extension and never by name (legacyPlugins.ts).
   */
  interface Props {
    size: DrawerPluginSize;
    onSelectSize: (size: DrawerPluginSize) => void;
    format?: {
      value: DrawerFormatFilter;
      legacyExtension: string;
      onSelect: (value: DrawerFormatFilter) => void;
    };
  }

  let { size, onSelectSize, format }: Props = $props();

  let open = $state(false);

  /** Smallest first: the icon is the density of each — nine dots, nine
      cells, four squares, one. The hint says what the choice does where the
      name alone does not. */
  const SIZES = [
    { size: 'small', label: 'Small', hint: 'Names only', icon: DotsNineIcon },
    { size: 'medium', label: 'Medium', hint: 'Default', icon: GridNineIcon },
    { size: 'large', label: 'Large', hint: undefined, icon: SquaresFourIcon },
    { size: 'xlarge', label: 'Extra large', hint: undefined, icon: SquareIcon },
  ] as const satisfies readonly {
    size: DrawerPluginSize;
    label: string;
    hint: string | undefined;
    icon: unknown;
  }[];

  const current = $derived(SIZES.find((s) => s.size === size) ?? SIZES[1]);

  const formats = $derived(
    format
      ? ([
          { value: 'all', label: 'All plugins' },
          { value: 'vst3', label: 'VST3 only' },
          { value: 'legacy', label: `${format.legacyExtension} only` },
        ] as const satisfies readonly { value: DrawerFormatFilter; label: string }[])
      : [],
  );

  function pickSize(next: DrawerPluginSize) {
    onSelectSize(next);
    open = false;
  }

  function pickFormat(next: DrawerFormatFilter) {
    format?.onSelect(next);
    open = false;
  }
</script>

<Popover bind:open maxHeight={360} gap={6} ariaHasPopup="menu" panelClass="w-56">
  {#snippet trigger(props, isOpen)}
    <Button
      {...props}
      size="sm"
      class={['view-btn gap-1.5', isOpen && 'border-accent/60 text-accent']}
      aria-label="View: {current.label}{format && format.value !== 'all'
        ? `, ${formats.find((f) => f.value === format.value)?.label}`
        : ''}"
      tip="Size and plugin types"
      tipPlacement="bottom"
    >
      <span class="ctl-icon">
        <current.icon size={13} weight="bold" aria-hidden="true" />
      </span>
      <span class="view-label">View</span>
      <CaretDownIcon size={10} weight="bold" aria-hidden="true" class="view-caret opacity-70" />
    </Button>
  {/snippet}

  <div class="flex flex-col p-1.5 text-[.76rem]" role="menu" aria-label="Drawer view">
    <div class="menu-label">Size</div>
    {#each SIZES as option (option.size)}
      {@const on = size === option.size}
      <button
        type="button"
        role="menuitemradio"
        aria-checked={on}
        class={['menu-row', on && 'is-on']}
        onclick={() => pickSize(option.size)}
      >
        <option.icon size={13} weight="bold" aria-hidden="true" class="flex-none" />
        <span>{option.label}</span>
        {#if option.hint}
          <span class="ml-auto text-[.7rem] text-muted">{option.hint}</span>
        {/if}
      </button>
    {/each}
    {#if format}
      <div class="my-1 border-t border-[var(--edge-hair)]"></div>
      <div class="menu-label">Show</div>
      {#each formats as option (option.value)}
        {@const on = format.value === option.value}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={on}
          class={['menu-row', on && 'is-on']}
          onclick={() => pickFormat(option.value)}
        >
          <span class="grid w-[13px] flex-none place-items-center">
            {#if on}<CheckIcon size={12} weight="bold" aria-hidden="true" />{/if}
          </span>
          <span>{option.label}</span>
        </button>
      {/each}
    {/if}
  </div>
</Popover>

<style>
  .menu-label {
    padding: 0.35rem 0.5rem 0.25rem;
    font-size: 0.64rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-muted);
  }
  .menu-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.38rem 0.5rem;
    border-radius: 6px;
    text-align: left;
    color: color-mix(in srgb, var(--color-ink) 85%, transparent);
    cursor: pointer;
  }
  .menu-row:hover {
    background: color-mix(in srgb, var(--color-ink) 8%, transparent);
  }
  .menu-row:focus-visible {
    outline: var(--focus-ring);
  }
  .menu-row.is-on {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    color: var(--color-accent);
  }
  /* The icon boxed to the text's own line height, as Rescan's is, so the two
     header buttons are exactly the same height. */
  .ctl-icon {
    display: grid;
    place-items: center;
    width: 1lh;
    height: 1lh;
  }
</style>
