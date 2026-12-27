import { computed, DestroyRef, Directive, ElementRef, inject, input, signal } from '@angular/core';
import type { TvResolution } from '../../datafeed/resolution';

/**
 * The toolbar gives this row only space left after the other controls.
 * Its flex basis is independent of the rendered buttons, so measuring it
 * cannot cause the next frame to add and remove the same shortcut.
 */
@Directive({
  selector: '[appChartIntervalShortcuts]',
  exportAs: 'appChartIntervalShortcuts',
  host: {
    style: 'display: flex; flex: 1 1 0px; min-width: 0',
    '[style.max-width.px]': 'appChartIntervalShortcuts().length * slotWidth',
    '[attr.role]': "visible().length ? 'group' : null",
    '[attr.aria-label]': "visible().length ? 'Interval shortcuts' : null",
  },
})
export class ChartIntervalShortcutsDirective {
  readonly appChartIntervalShortcuts = input.required<readonly TvResolution[]>();
  readonly returnFocus = input.required<HTMLButtonElement>();
  readonly slotWidth = 44;
  private readonly capacity = signal(0);
  readonly visible = computed(() => this.appChartIntervalShortcuts().slice(0, this.capacity()));

  constructor() {
    // The full list also lives in the interval picker, including before the first measurement.
    if (typeof ResizeObserver === 'undefined') return;
    const row = inject(ElementRef<HTMLElement>).nativeElement;
    const observer = new ResizeObserver(([entry]) => {
      const slots = Math.floor(entry.contentRect.width / this.slotWidth);
      // Do not strand keyboard focus on the document when a resize removes a button.
      const active = row.ownerDocument.activeElement;
      if (active && row.contains(active) && Array.from(row.children).indexOf(active) >= slots) {
        this.returnFocus().focus({ preventScroll: true });
      }
      this.capacity.set(slots);
    });
    observer.observe(row);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
