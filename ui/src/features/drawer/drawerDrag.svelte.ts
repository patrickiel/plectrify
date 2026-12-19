import type { HTMLAttributes } from 'svelte/elements';

/**
 * The drawer's half of a drag out of it: whether a drag that lowered the
 * drawer out of the way has been carried back over it.
 *
 * Lowering is only ever "you are aiming at the rack, so here is the rack" —
 * and the moment the tile is carried back over the shelf that is no longer
 * true: the user is returning to the list to put the tile back, or to think
 * again about which one they meant. So the shelf is a hover target for the
 * whole of that drag, and the drawer rises to meet it. Leaving it lowers it
 * again. Visual and local, like `lowered` itself: nothing is persisted and it
 * dies with the drag. A drop in here places nothing — its headings are
 * automatic, so letting go over it is simply putting the tile back — except on
 * the Favourites tab in its custom order, where a drop between two tiles
 * moves one (ModuleDrawer).
 *
 * Markup contract: spread `{...drag.rootAttrs}` on the drawer root.
 */
export class DrawerDrag {
  dragBack = $state(false);

  #lowered: () => boolean;
  #onLeave: (() => void) | undefined;

  /** `onLeave` hears a drag leave the drawer for somewhere outside it. */
  constructor(lowered: () => boolean, onLeave?: () => void) {
    this.#lowered = lowered;
    this.#onLeave = onLeave;
  }

  get rootAttrs(): HTMLAttributes<HTMLDivElement> {
    return {
      ondragover: this.#backOver,
      ondragleave: this.#backLeave,
      ondrop: this.#clearBack,
      ondragend: this.#clearBack,
    };
  }

  #backOver = (): void => {
    if (this.#lowered()) this.dragBack = true;
  };

  /** dragleave also fires crossing between children, which would flicker the
      drawer shut on every internal boundary — so a leave counts only when the
      drag has genuinely gone somewhere outside the drawer. */
  #backLeave = (e: DragEvent): void => {
    const to = e.relatedTarget as Node | null;
    if (to && (e.currentTarget as HTMLElement).contains(to)) return;
    this.dragBack = false;
    this.#onLeave?.();
  };

  #clearBack = (): void => {
    this.dragBack = false;
  };
}
