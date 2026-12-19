<script lang="ts">
  import { ArrowClockwiseIcon, SlidersHorizontalIcon, TagIcon, WarningIcon } from 'phosphor-svelte';
  import type { BlacklistedPlugin, DrawerPluginSize } from '../../lib/engine/types';
  import Popover from '../../lib/components/Popover.svelte';
  import RowButton from '../../lib/components/RowButton.svelte';
  import SegmentedControl from '../../lib/components/SegmentedControl.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import type { DrawerFormatFilter } from './drawerTree';

  /**
   * The drawer's view menu: everything about how the drawer looks and what it
   * knows that is set once and then left alone — card size, plugin type, a
   * rescan, the plugins the last scan skipped, and renaming or deleting tags.
   *
   * Behind one button so that the header keeps only what is used every time
   * the drawer is open (the Patches/Plugins tabs, the search and TONE3000).
   * Two of these change what the drawer shows without being visible from the
   * list, so the button wears an amber dot while either is in effect: a
   * plugin type other than All, and skipped plugins nobody has looked at.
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
    blacklisted: BlacklistedPlugin[];
    onManageBlacklist: () => void;
    scanLabel: string;
    scanning: boolean;
    onScan: () => void;
    /** Undefined while there are no tags to edit. */
    onEditTags?: () => void;
  }

  let {
    size,
    onSelectSize,
    formatToggle,
    blacklisted,
    onManageBlacklist,
    scanLabel,
    scanning,
    onScan,
    onEditTags,
  }: Props = $props();

  let open = $state(false);

  const flagged = $derived(
    blacklisted.length > 0 || (formatToggle !== undefined && formatToggle.value !== 'all'),
  );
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
      {@attach tooltip('Size, plugin type, rescan, tags', { placement: 'bottom' })}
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
      <RowButton
        role="menuitem"
        dense
        class="gap-2 text-[.8rem]"
        disabled={scanning}
        onclick={() => {
          open = false;
          onScan();
        }}
      >
        <ArrowClockwiseIcon size={14} aria-hidden="true" />
        <span class="flex-1 truncate">{scanning ? 'Scanning…' : scanLabel}</span>
      </RowButton>
      {#if blacklisted.length > 0}
        <RowButton
          role="menuitem"
          dense
          class="gap-2 text-[.8rem] text-hot"
          onclick={() => {
            open = false;
            onManageBlacklist();
          }}
        >
          <WarningIcon size={14} weight="fill" aria-hidden="true" />
          <span class="flex-1 truncate"
            >{blacklisted.length}
            {blacklisted.length === 1 ? 'plugin' : 'plugins'} skipped…</span
          >
        </RowButton>
      {/if}
    </div>
  </div>
</Popover>
