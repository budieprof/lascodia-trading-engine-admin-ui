import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { kindWords, riQuery, riRef, riRoute } from '../../model/ri-links';

/**
 * A related-record reference as a link chip (redesign brief §3.2): give an engine reference key (`finding:12`,
 * `critic-pass:4`, `decision:investigation:21`) as `ref`, or `kind` + `id`. Renders kind + id (+ title when known) as
 * a link when the console has a page for it, mono text when it does not (never a guessed route), and the dashed
 * "hidden from you or does not exist" chip when the engine withheld it. Inline styles: used outside the area too.
 */
@Component({
  selector: 'app-ri-ref',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (withheld()) {
      <span class="ref hid" [attr.data-testid]="testId()"
        ><span class="k">{{ kindText() }}</span> hidden from you or does not exist</span
      >
    } @else if (view(); as v) {
      @if (v.route) {
        <a
          class="ref"
          [routerLink]="v.route"
          [queryParams]="v.query"
          [attr.data-testid]="testId()"
          [attr.title]="raw()"
          ><span class="k">{{ v.kind }}</span
          >&ngsp;<span class="v">{{ v.id }}</span>
          @if (title()) {
            &ngsp;<span class="t">{{ title() }}</span>
          }
        </a>
      } @else {
        <span class="ref plain" [attr.data-testid]="testId()" [attr.title]="raw()"
          ><span class="k">{{ v.kind }}</span
          >&ngsp;<code class="v">{{ v.id }}</code>
          @if (title()) {
            &ngsp;<span class="t">{{ title() }}</span>
          }
        </span>
      }
    } @else {
      <span class="ref none" [attr.data-testid]="testId()">{{ emptyText() }}</span>
    }
  `,
  styles: [
    `
      :host {
        display: inline;
      }
      .ref {
        display: inline-flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 4px;
        max-width: 100%;
        padding: 1px 7px;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline, rgba(0, 0, 0, 0.12));
        background: var(--rk-surface-sunken, transparent);
        font-size: 12px;
        line-height: 1.5;
        overflow-wrap: anywhere;
        text-decoration: none;
        color: var(--text-primary);
      }
      a.ref {
        color: var(--accent);
      }
      a.ref:hover .v {
        text-decoration: underline;
      }
      a.ref:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .v {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      code.v {
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
        font-weight: 500;
      }
      .t {
        color: var(--text-secondary);
        font-weight: 400;
      }
      .hid {
        border-style: dashed;
        background: transparent;
        color: var(--text-secondary);
      }
      .none {
        border: 0;
        background: transparent;
        color: var(--text-secondary);
        padding: 0;
      }
    `,
  ],
})
export class RiRefComponent {
  /** An engine reference key (`finding:12`). */
  readonly ref = input<string | null | undefined>(null);
  /** Or a kind + id. */
  readonly kind = input<string | null>(null);
  readonly id = input<number | string | null | undefined>(null);
  /** A known title after the id. */
  readonly title = input<string | null | undefined>(null);
  /** The engine withheld the record. */
  readonly withheld = input(false);
  readonly emptyText = input('none');
  readonly testId = input<string | null>(null);

  readonly raw = computed(() => this.ref() ?? null);
  readonly kindText = computed(() => {
    const k = this.kind();
    if (k) return kindWords(k);
    return riRef(this.ref())?.kind ?? 'Record';
  });

  readonly view = computed(() => {
    const k = this.kind();
    const id = this.id();
    if (k && id !== null && id !== undefined && id !== '') {
      return {
        kind: kindWords(k),
        id: typeof id === 'number' || /^\d+$/.test(String(id)) ? `#${id}` : String(id),
        route: riRoute(k, id),
        query: riQuery(k, id),
      };
    }
    const r = this.ref();
    if (!r) return null;
    return riRef(r) ?? { kind: 'Reference', id: r, route: null, query: null };
  });
}
