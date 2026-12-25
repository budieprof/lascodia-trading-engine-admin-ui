import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { RK_SEQUENTIAL, num } from '@shared/components/research-kit';

import { confusionMatrix, regimeLabel } from '../../model/market-logic';

/**
 * Predicted → realised as a 6 × 6 heatmap: rows predicted, columns realised, one sequential blue ramp, the diagonal
 * (right) outlined, every cell labelled with its count. It IS a table (accessible as one); the Table toggle shows the
 * plain list of pairs. Keys the console cannot place are listed as "other" — never dropped.
 */
@Component({
  selector: 'mi-confusion-heatmap',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="hm" [attr.data-testid]="testId()">
      <figcaption>
        <span class="t">{{ title() }}</span>
        <span class="u"
          >count of scorable classifications · {{ m().total }} in all ·
          {{ m().diagonal }} right</span
        >
        <button
          type="button"
          class="btn btn-sm btn-ghost"
          [attr.aria-pressed]="plain()"
          (click)="plain.set(!plain())"
        >
          Table<span class="sr-only"> of {{ title() }}</span>
        </button>
      </figcaption>
      @if (!m().total) {
        <p class="empty">No scorable classification yet for this version.</p>
      } @else if (plain()) {
        <div class="wrap" tabindex="0" role="region" [attr.aria-label]="title() + ' — pairs'">
          <table class="rk-table" data-testid="mi-confusion-pairs">
            <thead>
              <tr
                ><th scope="col">Predicted</th><th scope="col">Realised</th
                ><th scope="col" class="num">Count</th></tr
              >
            </thead>
            <tbody>
              @for (p of pairs(); track p.key) {
                <tr
                  ><td>{{ p.p }}</td
                  ><td>{{ p.r }}</td
                  ><td class="num">{{ p.n }}</td></tr
                >
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="wrap" tabindex="0" role="region" [attr.aria-label]="title() + ' — heatmap'">
          <table class="grid" data-testid="mi-confusion-grid">
            <caption class="sr-only"
              >Rows: what the detector predicted. Columns: what was realised.</caption
            >
            <thead>
              <tr>
                <th scope="col" class="corner">Predicted ↓ · realised →</th>
                @for (r of m().regimes; track r) {
                  <th scope="col">{{ label(r) }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of m().cells; track $index; let i = $index) {
                <tr>
                  <th scope="row">{{ label(m().regimes[i]) }}</th>
                  @for (c of row; track $index; let j = $index) {
                    <td
                      [class.diag]="i === j"
                      [style.background]="bg(c)"
                      [style.color]="ink(c)"
                      [attr.data-testid]="'mi-cm-' + m().regimes[i] + '-' + m().regimes[j]"
                      >{{ n(c) }}</td
                    >
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (m().other.length) {
        <p class="other" data-testid="mi-confusion-other">
          Other pairs the console could not place:
          @for (o of m().other; track o.key) {
            <code>{{ o.key }}</code> {{ o.count }}{{ $last ? '' : ' · ' }}
          }
        </p>
      }
    </figure>
  `,
  styles: [
    `
      .hm {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }
      figcaption {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
      }
      .t {
        font-size: 13px;
        font-weight: 600;
      }
      .u {
        font-size: 11px;
        color: var(--text-secondary);
        flex: 1 1 auto;
      }
      .wrap {
        overflow-x: auto;
        max-width: 100%;
      }
      .wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .grid {
        border-collapse: separate;
        border-spacing: 2px;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .grid th {
        font-size: 10.5px;
        font-weight: 600;
        color: var(--text-secondary);
        padding: 2px 6px;
        text-align: left;
        white-space: nowrap;
      }
      .grid thead th {
        text-align: center;
      }
      .grid td {
        min-width: 52px;
        height: 30px;
        text-align: center;
        border-radius: 4px;
        border: 1px solid var(--rk-hairline, var(--border));
      }
      .grid td.diag {
        outline: 2px solid var(--text-primary);
        outline-offset: -2px;
      }
      .corner {
        font-weight: 500;
      }
      .empty,
      .other {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class MiConfusionHeatmapComponent {
  readonly confusion = input<Record<string, number> | null | undefined>(null);
  readonly title = input('Confusion: predicted → realised');
  readonly testId = input<string | null>('mi-confusion');
  readonly plain = signal(false);
  readonly m = computed(() => confusionMatrix(this.confusion()));
  readonly label = regimeLabel;
  readonly pairs = computed(() => {
    const m = this.m();
    const out: { key: string; p: string; r: string; n: number }[] = [];
    m.cells.forEach((row, i) =>
      row.forEach((n, j) => {
        if (n)
          out.push({
            key: `${i}-${j}`,
            p: regimeLabel(m.regimes[i]),
            r: regimeLabel(m.regimes[j]),
            n,
          });
      }),
    );
    return out;
  });

  private step(c: number): number {
    const max = this.m().max;
    if (!c || !max) return -1;
    return Math.min(RK_SEQUENTIAL.length - 1, Math.floor((c / max) * (RK_SEQUENTIAL.length - 1)));
  }
  bg(c: number): string {
    const s = this.step(c);
    return s < 0 ? 'transparent' : RK_SEQUENTIAL[s];
  }
  /** Dark ink on the light steps, white on the dark ones (AA on every step). */
  ink(c: number): string {
    const s = this.step(c);
    return s < 0 ? 'var(--text-tertiary)' : s >= 3 ? '#ffffff' : '#0e1a2b';
  }
  n(c: number): string {
    return c ? num(c) : '0';
  }
}
