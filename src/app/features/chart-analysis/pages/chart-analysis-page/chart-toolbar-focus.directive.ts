import {
  type AfterViewInit,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

/** Follow the toolbar's container query, including when the sidebar changes width. */
@Directive({ selector: '[appChartToolbarFocus]' })
export class ChartToolbarFocusDirective implements AfterViewInit {
  readonly appChartToolbarFocus = input.required<boolean>();
  readonly moreHidden = output<void>();
  private readonly bar = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly destroy = inject(DestroyRef);

  ngAfterViewInit(): void {
    if (!this.appChartToolbarFocus() || typeof ResizeObserver === 'undefined') return;
    const bar = this.bar;
    let lost: HTMLButtonElement | null = null;
    let foldedAction: string | undefined;

    // Some browsers blur a display:none button before ResizeObserver fires.
    // Only recover that blur. Clicking elsewhere or tabbing away must win.
    const onBlur = (event: FocusEvent) => {
      const button = event.target;
      lost =
        button instanceof HTMLButtonElement &&
        !event.relatedTarget &&
        button.matches('.tb-wide, .tb-more-anchor button') &&
        !button.getClientRects().length
          ? button
          : null;
      if (!lost) foldedAction = undefined;
    };
    const observer = new ResizeObserver(() => {
      const doc = bar.ownerDocument;
      const active = doc.activeElement === doc.body ? lost : doc.activeElement;
      lost = null;
      const more = bar.querySelector<HTMLButtonElement>('button.tb-more');
      if (!more || !bar.getClientRects().length) return;
      const button = active instanceof HTMLButtonElement && bar.contains(active) ? active : null;
      if (more.getClientRects().length) {
        if (button?.matches('.tb-wide') && !button.getClientRects().length) {
          more.focus({ preventScroll: true });
          foldedAction = button.dataset['tbAction'];
        }
        return;
      }
      if (button?.closest('.tb-more-anchor')) {
        const action = button === more ? foldedAction : button.dataset['tbAction'];
        const wide = Array.from(bar.querySelectorAll<HTMLButtonElement>('button.tb-wide:enabled'));
        const peer = wide.find(
          (el) => el.dataset['tbAction'] === action && el.getClientRects().length,
        );
        const fallback = wide.find((el) => el.dataset['tbAction'] === 'settings');
        (peer ?? fallback)?.focus({ preventScroll: true });
      }
      foldedAction = undefined;
      // A hidden menu must leave the Escape stack even if focus has moved on.
      if (more.getAttribute('aria-expanded') === 'true') this.moreHidden.emit();
    });
    bar.addEventListener('focusout', onBlur);
    observer.observe(bar);
    this.destroy.onDestroy(() => {
      observer.disconnect();
      bar.removeEventListener('focusout', onBlur);
    });
  }
}
