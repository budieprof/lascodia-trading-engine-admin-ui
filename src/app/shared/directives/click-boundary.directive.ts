import { Directive, output } from '@angular/core';

/**
 * Optional pointer dismissal for a scrim or a native <dialog>. Only a direct hit counts:
 * clicking a control or empty space inside the panel must never cancel the dialog.
 * Keyboard dismissal belongs to appModalA11y or the native dialog, not a focusable scrim.
 */
@Directive({
  selector: '[appBackdropClick]',
  host: { '(click)': 'onClick($event)' },
})
export class BackdropClickDirective {
  readonly appBackdropClick = output<void>();

  protected onClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.appBackdropClick.emit();
  }
}

/** Keep clicks on descendant controls out of a parent row or document click-away listener. */
@Directive({
  selector: '[appClickBoundary]',
  host: { '(click)': '$event.stopPropagation()' },
})
export class ClickBoundaryDirective {}
