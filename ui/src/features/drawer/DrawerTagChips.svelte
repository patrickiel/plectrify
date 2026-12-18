<script lang="ts">
  import { StarIcon, XIcon } from 'phosphor-svelte';
  import InlineRenameInput from '../../lib/components/InlineRenameInput.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import type { TagChip } from './drawerTree';

  /**
   * The filter chips in the drawer's open bar: Favourites first, then the
   * tags its items carry, each with how many it would leave. Any number may be
   * chosen at once, and all must hold. `Edit tags` turns the row into the
   * place tags are renamed and deleted — everywhere, across both bars — which
   * is the one thing a tag on one card cannot do.
   */
  interface Props {
    chips: TagChip[];
    /** Every tag in use, for the edit mode, which also lists the ones this
        bar's current filter leaves at zero. */
    allTags: string[];
    editing: boolean;
    onToggleEditing: () => void;
    /** `null` is Favourites. */
    onToggle: (tag: string | null) => void;
    onRename: (from: string, to: string) => void;
    onDelete: (tag: string) => void;
  }

  let { chips, allTags, editing, onToggleEditing, onToggle, onRename, onDelete }: Props = $props();

  /** The tag whose chip is a rename field right now. */
  let renaming = $state<string | null>(null);

  const chipClass =
    'flex h-6 flex-none cursor-pointer items-center gap-1 rounded-full border px-2 text-[length:var(--drawer-font-label)] whitespace-nowrap transition-colors duration-120';
</script>

<div class="flex min-w-0 flex-1 items-center gap-1.5">
  <div
    class="chip-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto"
    role="group"
    aria-label={editing ? 'Edit tags' : 'Filter by tag'}
  >
    {#if editing}
      {#each allTags as tag (tag)}
        {#if renaming === tag}
          <InlineRenameInput
            value={tag}
            size="sm"
            ariaLabel="Rename tag {tag} everywhere"
            class="w-36 flex-none"
            onCommit={(value) => {
              renaming = null;
              onRename(tag, value);
            }}
            onCancel={() => (renaming = null)}
          />
        {:else}
          <!-- Favourites is a list of its own rather than a tag, so it has
               nothing to rename or delete and is not listed here. -->
          <span class={[chipClass, 'cursor-default gap-0.5 border-ink/25 pr-0.5 text-ink/85']}>
            <button
              type="button"
              class="cursor-text"
              onclick={() => (renaming = tag)}
              aria-label="Rename tag {tag}"
              {@attach tooltip('Rename everywhere')}>{tag}</button
            >
            <button
              type="button"
              class="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-danger/15 hover:text-danger"
              onclick={() => onDelete(tag)}
              aria-label="Delete tag {tag} everywhere"
              {@attach tooltip('Delete from every card')}
            >
              <XIcon size={11} weight="bold" />
            </button>
          </span>
        {/if}
      {:else}
        <span class="text-[length:var(--drawer-font-label)] text-muted">No tags yet.</span>
      {/each}
    {:else}
      {#each chips as chip (chip.tag ?? '')}
        <button
          type="button"
          class={[
            chipClass,
            chip.tag === null
              ? chip.selected
                ? 'border-hot bg-hot/20 text-ink'
                : 'border-hot/40 text-ink/85 hover:border-hot'
              : chip.selected
                ? 'border-accent bg-accent/15 text-ink'
                : 'border-ink/20 text-ink/85 hover:border-accent/60',
          ]}
          aria-pressed={chip.selected}
          onclick={() => onToggle(chip.tag)}
        >
          {#if chip.tag === null}
            <StarIcon size={11} weight="fill" class="text-hot" aria-hidden="true" />
            Favourites
          {:else}
            {chip.tag}
          {/if}
          <span class="tabular-nums opacity-60">{chip.count}</span>
        </button>
      {/each}
    {/if}
  </div>
  {#if editing || allTags.length > 0}
    <button
      type="button"
      class={[
        'flex-none cursor-pointer rounded-md px-2 py-1 text-[length:var(--drawer-font-label)] font-medium transition-colors duration-120',
        editing ? 'bg-accent text-accent-ink' : 'text-muted hover:bg-ink/10 hover:text-ink',
      ]}
      onclick={() => {
        renaming = null;
        onToggleEditing();
      }}
      aria-pressed={editing}
    >
      {editing ? 'Done' : 'Edit tags'}
    </button>
  {/if}
</div>

<style>
  /* The row scrolls sideways under a wheel or a trackpad; a bar of its own
     would double the header's height for a list that is usually short. */
  .chip-scroll {
    scrollbar-width: none;
  }
  .chip-scroll::-webkit-scrollbar {
    display: none;
  }
</style>
