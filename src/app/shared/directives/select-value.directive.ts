import {
  AfterContentChecked,
  DestroyRef,
  Directive,
  ElementRef,
  Renderer2,
  inject,
  input,
} from '@angular/core';

/**
 * The value a `<select>` shows, kept equal to the value the component is using:
 *
 *   <select [appSelectValue]="timeframe()" (change)="timeframe.set($any($event.target).value)">
 *     @for (t of timeframes; track t) { <option [value]="t">{{ t }}</option> }
 *   </select>
 *
 * Do NOT bind `[value]` on a select whose options are bound or come from `@for` / `@if`. Angular sets it before those
 * options exist, the browser drops it and shows the first option, and nothing sets it again. The person then sees a
 * value that is not in use, and picking it does nothing because no `change` fires. (Found 2026-12-26 on the price
 * ladder: "idle 1 min" over a real 5.) `select-value.guard.spec.ts` fails on a template that does it.
 *
 * This runs after the options of the same template were rendered, on every check, so it holds at first render, when
 * options arrive, change or go, and when the component refuses a pick (the box goes back to the value in use).
 *
 * A value that is not among the options is shown as "X (not in the list)", in a disabled option of its own that
 * goes away as soon as the value is listed. No value (null / undefined / '') shows the `value=""` option, or an empty
 * box when there is none.
 */
@Directive({ selector: 'select[appSelectValue]', standalone: true })
export class SelectValueDirective implements AfterContentChecked {
  readonly appSelectValue = input.required<unknown>();

  private readonly select = inject<ElementRef<HTMLSelectElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);
  /** The option added for a value that the list does not have. */
  private unlisted: HTMLOptionElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dropUnlisted());
  }

  ngAfterContentChecked(): void {
    const value = String(this.appSelectValue() ?? '');
    const listed = [...this.select.options].filter((o) => o !== this.unlisted);
    const match = listed.find((o) => o.value === value);
    if (match) {
      this.dropUnlisted();
      if (!match.selected) match.selected = true;
      return;
    }
    if (value === '') {
      this.dropUnlisted();
      if (this.select.selectedIndex !== -1) this.select.selectedIndex = -1;
      return;
    }
    // Before the choices have loaded, "not in the list" would be a false alarm: the plain value is enough.
    const text = listed.some((o) => o.value !== '') ? `${value} (not in the list)` : value;
    this.showUnlisted(value, text);
  }

  private showUnlisted(value: string, text: string): void {
    if (!this.unlisted) {
      this.unlisted = this.renderer.createElement('option') as HTMLOptionElement;
      this.unlisted.disabled = true;
      this.renderer.appendChild(this.select, this.unlisted);
    }
    const o = this.unlisted;
    if (o.value !== value) o.value = value;
    if (o.textContent !== text) o.textContent = text;
    if (!o.selected) o.selected = true;
  }

  private dropUnlisted(): void {
    this.unlisted?.remove();
    this.unlisted = null;
  }
}
