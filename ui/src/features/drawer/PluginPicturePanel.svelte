<script lang="ts">
  import { CameraIcon, FolderOpenIcon, TrashIcon } from 'phosphor-svelte';
  import RowButton from '../../lib/components/RowButton.svelte';
  import {
    describeThumbnailFailure,
    type ThumbnailStatus,
  } from '../../lib/engine/pluginThumbnails';

  /**
   * What can be done about a plugin's picture (issue #84): a large preview, and
   * capture the editor, choose an image, remove the picture, with a line saying
   * how the last of them went. Shown from the drawer (PluginPictureMenu) and
   * from a module's menu in the rack (ModuleCard), so the two offer the same.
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
  }: Props = $props();

  /** Whether a capture or choice was asked for since the panel was shown. The
      status is the plugin's last one, which may be a failure from an hour ago
      on another module; it is only this panel's news once asked here. The
      panel is mounted afresh each time it is shown, so this starts false. */
  let asked = $state(false);

  const statusLine = $derived.by(() => {
    if (!asked || !status) return null;
    if (status.phase === 'capturing') return 'Capturing the editor…';
    if (status.phase === 'failed') return describeThumbnailFailure(status.reason);
    return null;
  });

  const capturing = $derived(asked && status?.phase === 'capturing');
</script>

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
