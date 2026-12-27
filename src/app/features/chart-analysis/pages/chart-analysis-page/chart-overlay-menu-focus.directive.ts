import {
  type AfterViewInit,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
} from '@angular/core';

/** appModalA11y prevents page scrolling on focus and return. Reveal the control inside this menu only. */
@Directive({ selector: '[appChartOverlayMenuFocus]' })
export class ChartOverlayMenuFocusDirective implements AfterViewInit {
  readonly appChartOverlayMenuFocus = input.required<boolean>();
  private readonly menu = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly destroy = inject(DestroyRef);

  ngAfterViewInit(): void {
    if (!this.appChartOverlayMenuFocus()) return;
    const menu = this.menu;
    const reveal = () => {
      const active = menu.ownerDocument.activeElement;
      if (!active || active === menu || !menu.contains(active) || !menu.clientHeight) return;
      const control = active.getBoundingClientRect();
      if (!control.height) return;
      // Leave room for the 2 px focus ring and its 2 px offset.
      const top = menu.getBoundingClientRect().top + menu.clientTop;
      const bottom = top + menu.clientHeight;
      if (control.top < top + 4) menu.scrollTop += control.top - top - 4;
      else if (control.bottom > bottom - 4) menu.scrollTop += control.bottom - bottom + 4;
    };
    menu.addEventListener('focusin', reveal);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    observer?.observe(menu);
    this.destroy.onDestroy(() => {
      observer?.disconnect();
      menu.removeEventListener('focusin', reveal);
    });
  }
}
