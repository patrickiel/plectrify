<script lang="ts">
  import { FactoryIcon, StarIcon, XIcon } from 'phosphor-svelte';
  import InlineRenameInput from '../../lib/components/InlineRenameInput.svelte';
  import { tooltip } from '../../lib/components/tooltip.svelte';
  import type { TagChip } from './drawerTree';
  import { isMac } from '../../lib/platform';

  /**
   * The filter chips on the drawer's tag row: Favourites first, set apart by
   * a divider, then the tags the open tab's items carry, each with how many
   * it would leave, and on the Plugins tab the companies that make them,
   * behind a second divider: automatic tags, which Edit tags leaves alone. Any number may be chosen at once, and all must hold. Edit
   * tags (in the view menu) turns the row into the place tags are renamed and
   * deleted — everywhere, across both tabs — which is the one thing a tag on
   * one card cannot do; Done turns it back.
   */
  interface Props {
    chips: TagChip[];
    /** Every tag in use, for the edit mode, which also lists the ones this
        bar's current filter leaves at zero. */
    allTags: string[];
    editing: boolean;
    onDone: () => void;
    /** `null` is Favourites. `adding` is a click with the multi-select key
        held (Ctrl, or ⌘ on a Mac): that tag joins or leaves the chosen ones,
        where a plain click chooses it alone. */
    onToggle: (tag: string | null, adding: boolean) => void;
    onRename: (from: string, to: string) => void;
    onDelete: (tag: string) => void;
  }

  let { chips, allTags, editing, onDone, onToggle, onRename, onDelete }: Props = $props();

  /** The multi-select key, as the OS names it. */
  const multiKey = isMac ? '⌘' : 'Ctrl';

  /** The tag whose chip is a rename field right now. */
  let renaming = $state<string | null>(null);

  const chipClass =
    'flex h-[1.6rem] flex-none cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[length:var(--drawer-font-title)] whitespace-nowrap transition-colors duration-120';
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
      {#each chips as chip, i (chip.tag ?? '')}
        {#if i > 0 && chips[i - 1].tag === null}
          <!-- Favourites is a list of the user's own, not a tag: a hairline
               keeps it from reading as the first of them. -->
          <span class="mx-0.5 h-4 w-px flex-none bg-[var(--edge)]" aria-hidden="true"></span>
        {:else if i > 0 && chip.auto && !chips[i - 1].auto}
          <!-- The makers: tags nobody added, after the ones somebody did. -->
          <span class="mx-0.5 h-4 w-px flex-none bg-[var(--edge)]" aria-hidden="true"></span>
        {/if}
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
          onclick={(e) => onToggle(chip.tag, isMac ? e.metaKey : e.ctrlKey)}
          {@attach tooltip(
            chip.tag === null ? null : `${chip.auto ? 'Company · ' : ''}${multiKey}-click to add`,
          )}
        >
          {#if chip.tag === null}
            <StarIcon size={11} weight="fill" class="text-hot" aria-hidden="true" />
            Favourites
          {:else if chip.auto}
            <FactoryIcon size={12} class="text-muted" aria-hidden="true" />
            {chip.tag}
          {:else}
            {chip.tag}
          {/if}
          <span class="tabular-nums opacity-60">{chip.count}</span>
        </button>
      {:else}
        <!-- Nothing to filter by yet: say how there will be. -->
        <span class="text-[length:var(--drawer-font-label)] text-muted"
          >Click a card to tag it, or star it for Favourites.</span
        >
      {/each}
    {/if}
  </div>
  {#if editing}
    <button
      type="button"
      class="flex-none cursor-pointer rounded-md bg-accent px-2.5 py-1 text-[length:var(--drawer-font-label)] font-semibold text-accent-ink"
      onclick={() => {
        renaming = null;
        onDone();
      }}
    >
      Done
    </button>
  {/if}
</div>

<style>
  /* The row scrolls sideways under a wheel or a trackpad; a bar of its own
     would double the header's height for a list that is usually short. */
  .chip-scroll {
    scrollbar-width: none;
    /* Fades out at the right edge rather than cutting a chip in half, which is
       also what says there is more to scroll to. */
    mask-image: linear-gradient(to right, #000 calc(100% - 2.5rem), transparent);
  }
  .chip-scroll::-webkit-scrollbar {
    display: none;
  }
</style>
