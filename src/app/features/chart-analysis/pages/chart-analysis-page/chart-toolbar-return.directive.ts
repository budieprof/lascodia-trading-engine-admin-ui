import { DestroyRef, Directive, ElementRef, inject, input, type OnInit } from '@angular/core';

/** A dialog's original opener can disappear under the toolbar's container query. */
@Directive({ selector: '[appChartToolbarReturn]' })
export class ChartToolbarReturnDirective implements OnInit {
  readonly appChartToolbarReturn = input.required<'history' | 'compare' | 'settings' | null>();
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly destroy = inject(DestroyRef);

  ngOnInit(): void {
    const action = this.appChartToolbarReturn();
    if (!action) return;
    const doc = this.host.ownerDocument;
    const opener = doc.activeElement;
    if (!(opener instanceof HTMLButtonElement) || !opener.matches('.tb-more, .tb-wide')) return;
    const bar = opener.closest('header.toolbar');
    if (!bar || !this.host.closest('.chart-page')?.contains(bar)) return;

    // Let appModalA11y and native dialogs finish first. Only recover a lost
    // focus when the original button still exists but is no longer rendered.
    this.destroy.onDestroy(() =>
      queueMicrotask(() => {
        if (!opener.isConnected || doc.activeElement !== doc.body || opener.getClientRects().length)
          return;
        const selector = opener.matches('.tb-more')
          ? `button.tb-wide[data-tb-action="${action}"]`
          : 'button.tb-more';
        const target = bar.querySelector<HTMLButtonElement>(selector);
        if (target?.getClientRects().length) target.focus({ preventScroll: true });
      }),
    );
  }
}
