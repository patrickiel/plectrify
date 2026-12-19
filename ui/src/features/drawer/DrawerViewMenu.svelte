<script lang="ts">
  import { SlidersHorizontalIcon, TagIcon } from 'phosphor-svelte';
  import type { DrawerPluginSize, FavoritesSort } from '../../lib/engine/types';
  import Popover from '../../lib/components/Popover.svelte';
  import MenuCheckbox from '../../lib/components/MenuCheckbox.svelte';
  import RowButton from '../../lib/components/RowButton.svelte';
  import SegmentedControl from '../../lib/components/SegmentedControl.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import type { DrawerFormatFilter } from './drawerTree';

  /**
   * The drawer's view menu: everything about how the drawer looks and what it
   * knows that is set once and then left alone — card size, the Favourites
   * tab's order (while it is open), plugin type, whether the tag chips show,
   * and renaming or deleting tags.
   *
   * Behind one button so that the header keeps only what is used every time
   * the drawer is open (the tabs and the search). The rescan and the skipped
   * plugins are not here: they sit in the Plugins tab itself (`DrawerShelf`).
   * A plugin type other than All changes what the drawer shows without being
   * visible from the list, so the button wears an amber dot while one is
   * chosen.
   */
  interface Props {
    size: DrawerPluginSize;
    onSelectSize: (size: DrawerPluginSize) => void;
    /** The plugin-type switch, or undefined when there is only one format to
        show. The older format is labelled by its extension and never by name
        (legacyPlugins.ts). */
    formatToggle?: {
      value: DrawerFormatFilter;
      legacyExtension: string;
      onSelect: (value: DrawerFormatFilter) => void;
    };
    /** Undefined while there are no tags to edit. */
    onEditTags?: () => void;
    /** Whether the drawer shows its row of tag chips. */
    tagRow: { value: boolean; onChange: (value: boolean) => void };
    /** The Favourites tab's order, offered while that tab is open. */
    favoritesOrder?: { value: FavoritesSort; onSelect: (sort: FavoritesSort) => void };
  }

  let { size, onSelectSize, formatToggle, onEditTags, tagRow, favoritesOrder }: Props = $props();

  let open = $state(false);

  const flagged = $derived(formatToggle !== undefined && formatToggle.value !== 'all');
</script>

<Popover bind:open maxHeight={360} gap={6} ariaHasPopup="menu" panelClass="w-64">
  {#snippet trigger(props, isOpen)}
    <button
      {...props}
      type="button"
      class={[
        'view-btn relative flex flex-none cursor-pointer items-center justify-center rounded-lg border border-[color:var(--chrome-control-border)] bg-[color:var(--chrome-control-bg)] text-[color:var(--chrome-control-text)] shadow-[var(--chrome-control-shadow)] transition-colors hover:bg-[var(--chrome-control-hover-bg)] hover:text-ink',
        isOpen && 'bg-[var(--chrome-control-selected-bg)] text-ink',
      ]}
      aria-label={flagged ? 'View options — something needs a look' : 'View options'}
      {@attach tooltip('Size, order, plugin type, tags', { placement: 'bottom' })}
    >
      <SlidersHorizontalIcon size={15} weight="bold" aria-hidden="true" />
      {#if flagged}
        <span class="absolute top-1 right-1 size-1.5 rounded-full bg-hot" aria-hidden="true"></span>
      {/if}
    </button>
  {/snippet}

  <div class="flex flex-col gap-2 p-2">
    <div class="flex items-center justify-between gap-3 px-1">
      <span class="text-xs text-muted">Size</span>
      <SegmentedControl
        label="Card size"
        value={size}
        onSelect={onSelectSize}
        tipPlacement="bottom"
        options={[
          { value: 'small', label: 'S', ariaLabel: 'Small', tip: 'Small: names only' },
          { value: 'medium', label: 'M', ariaLabel: 'Medium', tip: 'Medium' },
          { value: 'large', label: 'L', ariaLabel: 'Large', tip: 'Large' },
          { value: 'xlarge', label: 'XL', ariaLabel: 'Extra large', tip: 'Extra large' },
        ]}
      />
    </div>
    {#if favoritesOrder}
      <div class="flex items-center justify-between gap-3 px-1">
        <span class="text-xs text-muted">Order</span>
        <SegmentedControl
          label="Favourites order"
          value={favoritesOrder.value}
          onSelect={favoritesOrder.onSelect}
          tipPlacement="bottom"
          options={[
            { value: 'name', label: 'A–Z', tip: 'By name' },
            { value: 'starred', label: 'Recent', tip: 'Most recently starred first' },
            { value: 'custom', label: 'Custom', tip: 'Your own order: drag tiles into place' },
          ]}
        />
      </div>
    {/if}
    {#if formatToggle}
      <div class="flex items-center justify-between gap-3 px-1">
        <span class="text-xs text-muted">Plugins</span>
        <SegmentedControl
          label="Plugin type"
          value={formatToggle.value}
          onSelect={formatToggle.onSelect}
          tipPlacement="bottom"
          options={[
            { value: 'all', label: 'All', tip: 'Every plugin' },
            { value: 'vst3', label: 'VST3', tip: 'VST3 plugins only' },
            {
              value: 'legacy',
              label: formatToggle.legacyExtension,
              tip: `${formatToggle.legacyExtension} plugins only`,
            },
          ]}
        />
      </div>
    {/if}
    <div class="flex flex-col border-t border-[var(--edge-hair)] pt-1.5" role="menu">
      <!-- Off until the user asks for it: the row is for someone who has
           started tagging, and a card's own menu is where tags are added. -->
      <MenuCheckbox checked={tagRow.value} label="Show tag filters" onChange={tagRow.onChange} />
      {#if onEditTags}
        <RowButton
          role="menuitem"
          dense
          class="gap-2 text-[.8rem]"
          onclick={() => {
            open = false;
            onEditTags?.();
          }}
        >
          <TagIcon size={14} aria-hidden="true" />
          <span class="flex-1 truncate">Edit tags…</span>
        </RowButton>
      {/if}
    </div>
  </div>
</Popover>
