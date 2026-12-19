<script lang="ts">
  import { CameraIcon, FolderOpenIcon, ImageIcon, TrashIcon } from 'phosphor-svelte';
  import type { ClassValue } from 'svelte/elements';
  import Popover from '../../lib/components/Popover.svelte';
  import RowButton from '../../lib/components/RowButton.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import {
    describeThumbnailFailure,
    type ThumbnailStatus,
  } from '../../lib/engine/pluginThumbnails';

  /**
   * A drawer plugin's picture, managed from the drawer (issue #84): one button
   * revealed on hover or focus, opening a small menu with a preview and the
   * three things that can be done about it — capture the editor, choose an
   * image, remove the picture — plus a line saying how the last of them went.
   *
   * One button and a menu rather than a row of three: the smallest drawer size
   * is a text chip about 20 px tall, with room for a single glyph at its end.
   * The button is a sibling of the draggable entry, never inside it, so pressing
   * it can never start the entry's drag; the menu is portalled to <body>.
   *
   * The picture belongs to the plugin, so every module hosting it — and the
   * drawer itself — shows the same one.
   */
  interface Props {
    pluginName: string;
    /** The picture, at a size suited to the preview; absent when there is none. */
    preview?: string;
    /** The last capture or choice the user asked for, for this plugin. */
    status?: ThumbnailStatus;
    /** Whether capturing is offered here at all. Off inside a DAW
        (HostCapabilities.thumbnailBatch), where a crashing editor takes the
        session down with it. */
    canCapture: boolean;
    /** A run of captures is already going (from Settings, or another
        capture): the engine takes one at a time. */
    captureBusy?: boolean;
    onCapture: () => void;
    onChoose: () => void;
    onRemove: () => void;
    /** Positions the button over the entry. */
    class?: ClassValue;
  }

  let {
    pluginName,
    preview,
    status,
    canCapture,
    captureBusy = false,
    onCapture,
    onChoose,
    onRemove,
    class: className,
  }: Props = $props();

  let open = $state(false);

  /** Whether a capture or choice was asked for since the menu opened. The
      status is the plugin's last one, which may be a failure from an hour ago
      on a module in the rack; it is only this menu's news once asked here. */
  let asked = $state(false);

  const statusLine = $derived.by(() => {
    if (!asked || !status) return null;
    if (status.phase === 'capturing') return 'Capturing the editor…';
    if (status.phase === 'failed') return describeThumbnailFailure(status.reason);
    return null;
  });

  const capturing = $derived(asked && status?.phase === 'capturing');
</script>

<Popover
  bind:open
  maxHeight={420}
  gap={6}
  ariaHasPopup="menu"
  panelClass="w-64"
  onOpen={() => (asked = false)}
>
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

  <div class="flex flex-col gap-1.5 p-1.5">
    <!-- What the drawer and the rack show, large, so keeping it or replacing it
         is decided looking at it. -->
    <div
      class="flex aspect-[3/2] w-full items-center justify-center overflow-hidden rounded-md bg-ink/5 ring-1 ring-ink/10"
    >
      {#if preview}
        <img src={preview} alt="Picture of {pluginName}" class="h-full w-full object-contain" />
      {:else}
        <span class="px-3 text-center text-xs text-muted">
          No picture yet.{canCapture
            ? ' Capture the editor, or choose an image.'
            : ' Choose an image.'}
        </span>
      {/if}
    </div>
    <div class="flex flex-col text-[.8rem]" role="menu" aria-label="Picture of {pluginName}">
      {#if canCapture}
        <RowButton
          role="menuitem"
          dense
          disabled={capturing || captureBusy}
          onclick={() => {
            asked = true;
            onCapture();
          }}
        >
          <CameraIcon size={15} aria-hidden="true" />
          <span class="flex-1 truncate">Capture from editor</span>
          <span class="text-xs text-muted">{preview ? 'retake' : 'capture'}</span>
        </RowButton>
      {/if}
      <RowButton
        role="menuitem"
        dense
        onclick={() => {
          asked = true;
          onChoose();
        }}
      >
        <FolderOpenIcon size={15} aria-hidden="true" />
        <span class="flex-1 truncate">Choose image…</span>
        <span class="text-xs text-muted">file</span>
      </RowButton>
      {#if preview}
        <RowButton role="menuitem" dense class="enabled:hover:text-danger" onclick={onRemove}>
          <TrashIcon size={15} aria-hidden="true" />
          <span class="flex-1 truncate">Remove picture</span>
        </RowButton>
      {/if}
    </div>
    {#if statusLine}
      <p class="px-2 pb-0.5 text-xs leading-snug text-muted" role="status">{statusLine}</p>
    {/if}
  </div>
</Popover>
