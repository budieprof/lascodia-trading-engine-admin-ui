import {
  type AfterViewInit,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

// Match the saved-layout popup. The phone toolbar is a positioned container,
// so both insets are relative to the bar even if the trigger wraps to row two.
const WRAPPED_PICKER = {
  left: '4px',
  right: '4px',
  'min-width': '0',
  'max-width': 'calc(100% - 8px)',
  'max-height': 'min(480px, 58dvh)',
};

/** Follow the toolbar's container query, including when the sidebar changes width. */
@Directive({ selector: '[appChartToolbarFocus]', exportAs: 'appChartToolbarFocus' })
export class ChartToolbarFocusDirective implements AfterViewInit {
  readonly appChartToolbarFocus = input.required<boolean>();
  readonly moreHidden = output<void>();
  readonly pickerStyles = signal<typeof WRAPPED_PICKER | null>(null);
  private readonly bar = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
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
      this.pickerStyles.set(getComputedStyle(bar).flexWrap === 'wrap' ? WRAPPED_PICKER : null);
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
