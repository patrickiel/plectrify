import { tick } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import { insertionIndex, placeAmong, sameOrder, type Box } from './sortable';

/**
 * Dragging a tile into place among others: the Favourites tab in its custom
 * order (ModuleDrawer).
 *
 * The tile itself is lifted and follows the pointer, the others slide aside
 * live to show where it will land (the list's `animate:flip` does the
 * sliding; this only changes the order it draws), and letting go settles the
 * tile into the gap it opened. No browser ghost, and no insertion bar to aim
 * at: the gap is the preview.
 *
 * It is still an HTML5 drag underneath, and that is deliberate — the same
 * gesture carried up out of the drawer drops the tile on the rack, whose drop
 * zones are HTML5 ones. So the browser's drag image is swapped for a
 * transparent pixel and the lifted copy is drawn by hand, following the
 * coordinates every `dragover` reports wherever the pointer is: over the rack
 * it is the same tile still in hand rather than a ghost of it.
 *
 * The copy lives on `document.body`, because the drawer clips — it would
 * vanish at the drawer's edge on the way to the rack. The drawer is zoomed by
 * the UI scale and the body is not, so the copy carries that zoom itself,
 * measured off the tile rather than read from a setting.
 *
 * Markup contract: `{@attach sort.area}` on the element a drop counts in (the
 * scrolling panel, so the space under a short list is its end rather than
 * outside it), `{@attach sort.list}` on the element laying the slots out (and
 * their offset parent), each slot carrying `data-sort-key` and calling `start`
 * and `end` from its dragstart and dragend; the list draws `order(keys)`
 * rather than its own order (see ModuleDrawer).
 */

/** A pixel that is not there, decoded ahead of the first drag — an image
    still loading when `setDragImage` asks for it gives the default ghost. */
const NO_GHOST: HTMLImageElement | null =
  typeof Image === 'undefined'
    ? null
    : Object.assign(new Image(), {
        src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      });

/** How long a slide or a settle takes. */
export const SORT_MS = 220;
/** The settle's curve: fast out of the hand, gentle into place. */
const SETTLE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** How much bigger the tile is in hand than at rest. */
const LIFT_SCALE = 1.04;

interface Options {
  /** The list's own order — every key, including any a search has left off
      screen: what a drag starts from and goes back to. */
  keys: () => readonly string[];
  /** Store a new order. */
  commit: (keys: string[]) => void;
  reducedMotion: () => boolean;
}

export class TileSort {
  /** The tile in hand: its slot draws as the gap. Kept until it has settled. */
  dragKey = $state<string | null>(null);
  /** The order shown while a drag is in progress, and after a drop until the
      stored order has caught up — without it the list would snap back to the
      old order for the moment the store takes, then forward again. */
  #preview = $state<string[] | null>(null);
  #pendingTimer: ReturnType<typeof setTimeout> | undefined;

  #opts: Options;
  #area: HTMLElement | undefined;
  #list: HTMLElement | undefined;
  #lift: { outer: HTMLElement; inner: HTMLElement; grabX: number; grabY: number } | null = null;
  #pointer: { x: number; y: number } | null = null;
  #frame = 0;
  #dropped = false;
  #committed = false;
  #dragging = false;

  constructor(opts: Options) {
    this.#opts = opts;
  }

  /** The order to draw in, given the list's own (all keys). */
  order(keys: readonly string[]): readonly string[] {
    const preview = this.#preview;
    if (!preview) return keys;
    // Something starred or unstarred meanwhile: the preview is stale.
    if (preview.length !== keys.length || !keys.every((k) => preview.includes(k))) return keys;
    return preview;
  }

  /** Lift the tile in `slot`. Call from the slot's dragstart, after the tile's
      own handler has set the payload. */
  start(e: DragEvent, key: string, slot: HTMLElement): void {
    if (!e.dataTransfer || !NO_GHOST) return;
    this.#cleanup();
    e.dataTransfer.setDragImage(NO_GHOST, 0, 0);

    const rect = slot.getBoundingClientRect();
    const zoom = slot.offsetWidth > 0 ? rect.width / slot.offsetWidth : 1;
    const grabX = e.clientX - rect.left;
    const grabY = e.clientY - rect.top;

    const outer = document.createElement('div');
    outer.className = 'tile-sort-lift';
    outer.setAttribute('aria-hidden', 'true');
    Object.assign(outer.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      zIndex: '1000',
      pointerEvents: 'none',
      transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
      willChange: 'transform',
    });
    const inner = slot.cloneNode(true) as HTMLElement;
    inner.removeAttribute('data-sort-key');
    inner.inert = true;
    Object.assign(inner.style, {
      zoom: String(zoom),
      width: `${slot.offsetWidth}px`,
      height: `${slot.offsetHeight}px`,
      // Grows from where it was taken hold of, so the grip stays under the
      // pointer.
      transformOrigin: `${grabX / zoom}px ${grabY / zoom}px`,
      transition: this.#opts.reducedMotion()
        ? 'none'
        : `transform 150ms ${SETTLE_EASE}, filter 150ms ${SETTLE_EASE}`,
      borderRadius: '0.75rem',
    });
    outer.append(inner);
    document.body.append(outer);
    // Lifted on the next frame, so the growth and the shadow are seen.
    requestAnimationFrame(() => {
      inner.style.transform = `scale(${LIFT_SCALE})`;
      inner.style.filter = 'drop-shadow(0 14px 28px rgb(0 0 0 / 0.45))';
    });

    this.#lift = { outer, inner, grabX, grabY };
    this.#pointer = { x: e.clientX, y: e.clientY };
    this.#dropped = false;
    this.#committed = false;
    this.#dragging = true;
    window.addEventListener('dragover', this.#track, true);
    window.addEventListener('drag', this.#track, true);

    // The gap opens a frame later: Chromium abandons a drag whose source
    // changes under it during dragstart.
    requestAnimationFrame(() => {
      if (!this.#dragging) return;
      this.dragKey = key;
      this.#preview = [...this.#opts.keys()];
    });
  }

  /** The area: a drop is accepted anywhere in it. */
  area: Attachment<HTMLElement> = (el) => {
    this.#area = el;
    const over = (e: DragEvent) => this.#over(e);
    const drop = (e: DragEvent) => this.#drop(e);
    el.addEventListener('dragover', over);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragover', over);
      el.removeEventListener('drop', drop);
      if (this.#area === el) this.#area = undefined;
    };
  };

  /** The element laying the slots out. */
  list: Attachment<HTMLElement> = (el) => {
    this.#list = el;
    return () => {
      if (this.#list === el) this.#list = undefined;
    };
  };

  #over(e: DragEvent): void {
    if (!this.#dragging) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  /** A drop in the area keeps the order the gap shows. */
  #drop(e: DragEvent): void {
    if (!this.#dragging) return;
    e.preventDefault();
    this.#dropped = true;
    const order = this.#preview;
    if (order && !sameOrder(order, this.#opts.keys())) {
      this.#opts.commit(order);
      this.#committed = true;
      this.#holdPreview(order);
    }
  }

  /** The slot's dragend: wherever the drag finished. Let go in the area, or
      abandoned (Escape, a drop nothing took), the tile settles into its gap;
      taken by the rack, it is gone from the hand at once. */
  async end(e: DragEvent): Promise<void> {
    if (!this.#dragging) return;
    this.#dragging = false;
    window.removeEventListener('dragover', this.#track, true);
    window.removeEventListener('drag', this.#track, true);
    cancelAnimationFrame(this.#frame);

    const lift = this.#lift;
    const placedElsewhere = !this.#dropped && e.dataTransfer?.dropEffect !== 'none';
    // Only a drop that changed the order holds its preview (#holdPreview).
    if (!this.#committed) this.#preview = null;
    if (!lift || placedElsewhere || this.dragKey === null) {
      this.#finish();
      return;
    }

    await tick();
    const key = this.dragKey;
    const list = this.#list;
    const slot = list?.querySelector<HTMLElement>(`[data-sort-key="${CSS.escape(key)}"]`);
    if (!list || !slot || this.#opts.reducedMotion()) {
      this.#finish();
      return;
    }
    // Where the gap is once the others have finished sliding, not where it is
    // drawn mid-slide: its layout box, offset by the list's own position.
    const listRect = list.getBoundingClientRect();
    const zoom = list.offsetWidth > 0 ? listRect.width / list.offsetWidth : 1;
    const x = listRect.left + slot.offsetLeft * zoom;
    const y = listRect.top + slot.offsetTop * zoom;

    const settle = `${SORT_MS}ms ${SETTLE_EASE}`;
    lift.outer.style.transition = `transform ${settle}`;
    lift.inner.style.transition = `transform ${settle}, filter ${settle}`;
    lift.outer.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    lift.inner.style.transform = 'scale(1)';
    lift.inner.style.filter = 'drop-shadow(0 0 0 rgb(0 0 0 / 0))';
    await new Promise((resolve) => setTimeout(resolve, SORT_MS));
    if (this.#lift === lift) this.#finish();
  }

  /** Every position the drag reports, wherever it is. Drawn once a frame. */
  #track = (e: DragEvent): void => {
    // Firefox reports 0,0 on `drag`; `dragover` carries the real position.
    if (e.clientX === 0 && e.clientY === 0) return;
    this.#pointer = { x: e.clientX, y: e.clientY };
    if (!this.#frame) this.#frame = requestAnimationFrame(this.#draw);
  };

  #draw = (): void => {
    this.#frame = 0;
    const lift = this.#lift;
    const pointer = this.#pointer;
    if (!lift || !pointer || !this.#dragging) return;
    lift.outer.style.transform = `translate3d(${pointer.x - lift.grabX}px, ${pointer.y - lift.grabY}px, 0)`;

    const key = this.dragKey;
    const area = this.#area;
    const list = this.#list;
    if (key === null || !area || !list) return;
    const keys = this.#opts.keys();
    const a = area.getBoundingClientRect();
    const inside =
      pointer.x >= a.left && pointer.x < a.right && pointer.y >= a.top && pointer.y < a.bottom;
    // Out of the area the gap goes back where the tile came from: it is on
    // its way to the rack, or being put back.
    let next: string[] = [...keys];
    if (inside) {
      const listRect = list.getBoundingClientRect();
      const zoom = list.offsetWidth > 0 ? listRect.width / list.offsetWidth : 1;
      const boxes: Box[] = [];
      const shown: string[] = [];
      for (const slot of list.querySelectorAll<HTMLElement>('[data-sort-key]')) {
        if (slot.dataset.sortKey === key) continue;
        shown.push(slot.dataset.sortKey!);
        boxes.push({
          left: slot.offsetLeft,
          top: slot.offsetTop,
          width: slot.offsetWidth,
          height: slot.offsetHeight,
        });
      }
      const x = (pointer.x - listRect.left) / zoom;
      const y = (pointer.y - listRect.top) / zoom;
      next = placeAmong(keys, key, shown, insertionIndex(boxes, x, y));
    }
    if (!this.#preview || !sameOrder(next, this.#preview)) this.#preview = next;
  };

  /** Keep showing a dropped order until the store has it, or for a second. */
  #holdPreview(order: string[]): void {
    clearTimeout(this.#pendingTimer);
    this.#preview = order;
    this.#pendingTimer = setTimeout(() => {
      if (!this.#dragging) this.#preview = null;
    }, 1000);
  }

  #finish(): void {
    this.#lift?.outer.remove();
    this.#lift = null;
    this.dragKey = null;
  }

  #cleanup(): void {
    window.removeEventListener('dragover', this.#track, true);
    window.removeEventListener('drag', this.#track, true);
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#dragging = false;
    this.#finish();
  }

  /** Drop anything still in hand — the list is going away. */
  destroy(): void {
    clearTimeout(this.#pendingTimer);
    this.#cleanup();
  }
}
