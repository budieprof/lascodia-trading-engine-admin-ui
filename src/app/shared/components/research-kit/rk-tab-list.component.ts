import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  model,
} from '@angular/core';

/** One in-page tab. */
export interface RkTabItem {
  readonly id: string;
  readonly label: string;
  /** A count after the label ("3"). */
  readonly count?: number | string | null;
  /** The group the tab belongs to (a divider before a new group). */
  readonly group?: string;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/**
 * An in-page tab list (kit v3): ARIA tabs (`role="tablist"` / `tab`, `aria-selected`, roving tabindex, ← → Home End),
 * optional groups (a divider and the group's name read before its first tab) and counts. It switches a VIEW inside a
 * page; it does not route. For area navigation use `rk-tab-nav`; for a view kept in the URL use `rk-tab-nav` with
 * `queryParams` tabs. The panel is the caller's: give it `role="tabpanel"` and `aria-labelledby="<idPrefix>-<id>"`.
 *
 *   <rk-tab-list label="Comparison views" idPrefix="cmp" [tabs]="views" [(value)]="view" />
 */
@Component({
  selector: 'rk-tab-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tl" role="tablist" [attr.aria-label]="label()" (keydown)="onKey($event)">
      @for (t of tabs(); track t.id; let i = $index) {
        @if (i > 0 && t.group && t.group !== tabs()[i - 1].group) {
          <span class="divider" aria-hidden="true"></span>
        }
        <button
          type="button"
          role="tab"
          class="tab"
          [id]="idPrefix() + '-' + t.id"
          [attr.aria-selected]="t.id === value()"
          [attr.aria-controls]="controls() ? idPrefix() + '-panel' : null"
          [attr.tabindex]="t.id === value() ? 0 : -1"
          [disabled]="!!t.disabled"
          [attr.data-testid]="t.testId ?? null"
          (click)="select(t)"
        >
          {{ t.label }}
          @if (t.count !== undefined && t.count !== null) {
            <span class="count">{{ t.count }}</span>
          }
        </button>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .tl {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .tab {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 10px;
        border: 0;
        border-bottom: 2px solid transparent;
        margin-bottom: -1px;
        background: transparent;
        font: inherit;
        font-size: 13px;
        color: var(--text-secondary);
        cursor: pointer;
        white-space: nowrap;
      }
      .tab:hover:not(:disabled) {
        color: var(--text-primary);
      }
      .tab[aria-selected='true'] {
        color: var(--text-primary);
        font-weight: 600;
        border-bottom-color: var(--accent);
      }
      .tab:disabled {
        color: var(--text-tertiary);
        cursor: not-allowed;
      }
      .tab:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
        border-radius: 6px;
      }
      .count {
        min-width: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        font-size: 11px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .divider {
        width: 1px;
        height: 18px;
        margin: 0 6px;
        background: var(--rk-hairline-strong, var(--border));
      }
    `,
  ],
})
export class RkTabListComponent {
  readonly tabs = input.required<readonly RkTabItem[]>();
  readonly label = input.required<string>();
  /** Prefix of every tab's id (`<idPrefix>-<tab id>`), so a panel can name its tab. */
  readonly idPrefix = input('rk-tab');
  /** Point every tab's aria-controls at `<idPrefix>-panel`. */
  readonly controls = input(true);
  readonly value = model<string | null>(null);
  private readonly host = inject(ElementRef<HTMLElement>);

  private readonly enabled = computed(() => this.tabs().filter((t) => !t.disabled));

  select(t: RkTabItem): void {
    if (!t.disabled) this.value.set(t.id);
  }

  onKey(e: KeyboardEvent): void {
    const list = this.enabled();
    if (!list.length) return;
    const i = Math.max(
      0,
      list.findIndex((t) => t.id === this.value()),
    );
    let next: RkTabItem | null = null;
    if (e.key === 'ArrowRight') next = list[(i + 1) % list.length];
    else if (e.key === 'ArrowLeft') next = list[(i - 1 + list.length) % list.length];
    else if (e.key === 'Home') next = list[0];
    else if (e.key === 'End') next = list[list.length - 1];
    if (!next) return;
    e.preventDefault();
    this.value.set(next.id);
    const el = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[id="${this.idPrefix()}-${next.id}"]`,
    );
    el?.focus();
  }
}
