<script lang="ts">
  import { ImageIcon } from 'phosphor-svelte';
  import type { ClassValue } from 'svelte/elements';
  import Popover from '../../lib/components/Popover.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import type { ThumbnailStatus } from '../../lib/engine/pluginThumbnails';
  import PluginPicturePanel from './PluginPicturePanel.svelte';

  /**
   * A drawer plugin's picture, managed from the drawer (issue #84): one button
   * revealed on hover or focus, opening a small menu with the picture panel
   * (PluginPicturePanel) — the same one a module's menu in the rack shows.
   *
   * One button and a menu rather than a row of three: the smallest drawer size
   * is a text chip about 20 px tall, with room for a single glyph at its end.
   * The button is a sibling of the draggable entry, never inside it, so pressing
   * it can never start the entry's drag; the menu is portalled to <body>.
   */
  interface Props {
    pluginName: string;
    /** The picture, at a size suited to the preview; absent when there is none. */
    preview?: string;
    status?: ThumbnailStatus;
    canCapture: boolean;
    captureBusy?: boolean;
    onCapture: () => void;
    onChoose: () => void;
    onRemove: () => void;
    /** Positions the button over the entry. */
    class?: ClassValue;
  }

  let { pluginName, class: className, ...panel }: Props = $props();

  let open = $state(false);
</script>

<Popover bind:open maxHeight={420} gap={6} ariaHasPopup="menu" panelClass="w-64">
  {#snippet trigger(props, isOpen)}
    <!-- Hidden until the entry is hovered or anything in it has focus, and
         kept showing while its menu is open. Backed like the patch tiles'
         hover buttons, so it stays legible over a picture or a name. -->
    <button
      {...props}
      type="button"
      class={[
        'flex cursor-pointer items-center justify-center rounded bg-[color-mix(in_srgb,var(--color-panel-solid)_88%,transparent)] p-1 text-muted opacity-0 transition-opacity group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 hover:text-accent focus-visible:opacity-100',
        isOpen && 'text-accent opacity-100',
        className,
      ]}
      draggable="false"
      data-picture-menu
      aria-label="Picture of {pluginName}"
      {@attach tooltip('Picture')}
    >
      <ImageIcon size={13} weight="bold" aria-hidden="true" />
    </button>
  {/snippet}

  <PluginPicturePanel {pluginName} {...panel} />
</Popover>
