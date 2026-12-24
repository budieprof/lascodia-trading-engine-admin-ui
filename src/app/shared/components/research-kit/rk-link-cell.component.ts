import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ICellRendererAngularComp } from 'ag-grid-angular';
import type { ICellRendererParams } from 'ag-grid-community';

/** `cellRendererParams` of `RkLinkCellComponent`. */
export interface RkLinkCellParams<T = unknown> {
  /** The record's route (null = plain text: hidden, missing). */
  route: (row: T) => string | readonly (string | number)[] | null;
  queryParams?: (row: T) => Record<string, string | number | boolean | null> | null;
  /** The text (default: the cell's formatted value). */
  text?: (row: T) => string;
  /** A test id per link (`rk-row-<id>` style), so a spec can find one record's link. */
  testId?: (row: T) => string | null;
}

/**
 * A router-link cell for `app-data-table` (kit v3): the record a cell names is a real link (keyboard, middle-click,
 * screen-reader role) instead of a row click. The data table ignores row clicks that land on a link, so the two never
 * fire together.
 *
 *   { field: 'name', headerName: 'Study', cellRenderer: RkLinkCellComponent,
 *     cellRendererParams: { route: (s) => ['/research-studio', s.id] } satisfies RkLinkCellParams<Study> }
 */
@Component({
  selector: 'rk-link-cell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (route(); as r) {
      <a class="lc" [routerLink]="r" [queryParams]="query()" [attr.data-testid]="testId()">{{
        text()
      }}</a>
    } @else {
      <span [attr.data-testid]="testId()">{{ text() }}</span>
    }
  `,
  styles: [
    `
      /* Kit policy (v4): a record link in a cell is underlined — quiet, firmer on hover (WCAG 1.4.1). */
      .lc {
        color: var(--accent);
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .lc:hover {
        text-decoration-color: currentColor;
      }
      .lc:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
        border-radius: 3px;
      }
    `,
  ],
})
export class RkLinkCellComponent implements ICellRendererAngularComp {
  private readonly p = signal<(ICellRendererParams & RkLinkCellParams) | null>(null);
  readonly route = computed(() => {
    const p = this.p();
    return p?.data ? p.route(p.data) : null;
  });
  readonly query = computed(() => {
    const p = this.p();
    return p?.data && p.queryParams ? p.queryParams(p.data) : null;
  });
  readonly text = computed(() => {
    const p = this.p();
    if (!p) return '';
    if (p.data && p.text) return p.text(p.data);
    return String(p.valueFormatted ?? p.value ?? '—');
  });
  readonly testId = computed(() => {
    const p = this.p();
    return p?.data && p.testId ? p.testId(p.data) : null;
  });

  agInit(params: ICellRendererParams & RkLinkCellParams): void {
    this.p.set(params);
  }

  refresh(params: ICellRendererParams & RkLinkCellParams): boolean {
    this.p.set(params);
    return true;
  }
}
