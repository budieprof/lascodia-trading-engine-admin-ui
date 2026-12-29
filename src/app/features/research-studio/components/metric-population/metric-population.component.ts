import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { ofTotal } from '@shared/components/research-kit';

import { type MetricPopulation, fractionText } from '../../model/metric-population';
import { fmt } from '../../research-studio.logic';
import { StudioFoldPipe } from '../studio-pipes';

/**
 * "Clicking a metric shows the population, exclusions, numerator and denominator" (plan §1). A dialog (focus moves
 * in, Escape closes, focus returns to the metric that opened it).
 */
@Component({
  selector: 'app-rs-metric-population',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective, StudioFoldPipe],
  template: `
    @let m = metric();
    <div class="backdrop" (click)="closed.emit()" aria-hidden="true"></div>
    <div
      class="dlg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rs-metric-title"
      appModalA11y
      (dismiss)="closed.emit()"
    >
      <header class="head">
        <h3 id="rs-metric-title">
          {{ m.title }}
          @if (subject()) {
            — {{ subject() }}
          }
        </h3>
        <button type="button" class="btn" data-autofocus (click)="closed.emit()" aria-label="Close">
          ×
        </button>
      </header>
      <!-- The value with its unit (skill and rates as %, Brier on its 0–1 scale), never a bare 6-decimal figure. -->
      <p class="val" data-testid="rs-metric-value">
        <strong>{{ value() }}</strong>
        @if (unit().note) {
          <span class="unit">{{ unit().note }}</span>
        }
      </p>
      <p>{{ m.definition }}</p>
      @if (fraction(); as f) {
        <p class="frac" data-testid="rs-metric-fraction">
          @if (counts(); as c) {
            <strong>{{ c }}</strong> ·
          }
          <span>{{ m.numerator?.label }}</span> ÷
          <span>{{ m.denominator?.label }}</span><br /><code>{{ f }}</code>
        </p>
      } @else if (m.numerator) {
        <p class="frac">
          {{ m.numerator.label }}: <code>{{ fmtNum(m.numerator.value) }}</code>
        </p>
      }
      @if (m.check; as c) {
        <p [class]="c.matches ? 'ok' : 'warn'" role="status">
          ✓ Recomputed from {{ c.rows }} stored predictions: {{ show(c.value) }} —
          {{
            c.matches
              ? 'matches the engine.'
              : 'does NOT match the engine’s figure; treat this metric with caution and report it.'
          }}
        </p>
      }
      <h4>Population</h4>
      <p>{{ m.population }}</p>
      @if (m.exclusions.length) {
        <h4>Excluded rows</h4>
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Excluded rows">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Reason</th>
                <th scope="col">Partition</th>
                <th scope="col" class="num">Rows</th>
              </tr>
            </thead>
            <tbody>
              @for (e of m.exclusions; track e.reason) {
                <tr>
                  <td>{{ e.reason }}</td>
                  <td>{{ e.partition }}</td>
                  <td class="num">{{ e.count }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (m.perFold.length) {
        <h4>Per fold</h4>
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Metric per fold">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Fold</th>
                <th scope="col" class="num">Rows</th>
                <th scope="col" class="num">{{ m.title }}{{ unit().header }}</th>
              </tr>
            </thead>
            <tbody>
              @for (f of m.perFold; track f.fold) {
                <tr>
                  <td>{{ f.fold | rsFold: 'n' }}</td>
                  <td class="num">{{ f.n }}</td>
                  <td class="num">{{ show(f.value) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @for (n of m.notes; track $index) {
        <p class="muted small">{{ n }}</p>
      }
    </div>
  `,
  styles: [
    `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.35);
        z-index: 1000;
      }
      .dlg {
        position: fixed;
        z-index: 1001;
        top: 8vh;
        left: 50%;
        transform: translateX(-50%);
        width: min(640px, 94vw);
        max-height: 84vh;
        overflow: auto;
        background: var(--bg-primary, var(--bg-secondary, #fff));
        color: inherit;
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 14px 16px;
        font-size: 0.86rem;
        box-shadow: var(--shadow-lg, 0 10px 30px rgba(0, 0, 0, 0.25));
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      h3 {
        margin: 0;
        font-size: 1rem;
      }
      h4 {
        margin: 12px 0 4px;
        font-size: 0.86rem;
      }
      .val {
        font-size: 1.3rem;
        margin: 6px 0;
        font-variant-numeric: tabular-nums;
      }
      .unit {
        margin-left: 6px;
        font-size: 0.8rem;
        color: var(--text-secondary);
      }
      .num {
        text-align: right;
      }
      .frac code {
        font-size: 0.95rem;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 2px 9px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .ok {
        color: var(--profit);
      }
      .warn {
        color: var(--warning, #ff9500);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
      }
    `,
  ],
})
export class MetricPopulationComponent {
  readonly metric = input.required<MetricPopulation>();
  readonly subject = input<string | null>(null);
  readonly closed = output<void>();

  readonly fraction = computed(() =>
    fractionText(this.metric().numerator, this.metric().denominator, 4),
  );
  /** How the metric is read: its scale and decimals, from its title (presentation only; the value is the engine's). */
  readonly unit = computed(() => metricUnit(this.metric().title));
  readonly value = computed(() => this.show(this.metric().value));
  /** "27 of 90" when the numerator and denominator are counts. */
  readonly counts = computed(() => {
    const n = this.metric().numerator?.value;
    const d = this.metric().denominator?.value;
    return n != null && d != null && Number.isInteger(n) && Number.isInteger(d)
      ? ofTotal(n, d)
      : null;
  });

  /** The value in the metric's unit: a percentage for rates and skill, the stated decimals otherwise. */
  show(v: number | null | undefined): string {
    if (v == null || !Number.isFinite(v)) return '—';
    const u = this.unit();
    if (u.percent) return `${(v * 100).toFixed(2)} %`;
    if (u.digits === 0 || Number.isInteger(v)) return String(v);
    return `${fmt(v, u.digits)}${u.suffix}`;
  }

  fmtNum(v: number | null | undefined): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return Number.isInteger(v) ? String(v) : fmt(v, 6);
  }
}

/** The reading of a metric by its title: percent, decimals, a unit suffix and the note beside the value. */
export function metricUnit(title: string): {
  percent: boolean;
  digits: number;
  suffix: string;
  note: string;
  header: string;
} {
  const t = title.toLowerCase();
  if (/rate|skill/.test(t))
    return {
      percent: true,
      digits: 2,
      suffix: '',
      note: t.includes('skill') ? 'vs the baseline' : '',
      header: ' (%)',
    };
  if (t.includes('brier'))
    return { percent: false, digits: 4, suffix: '', note: '0–1, lower is better', header: '' };
  if (t.includes('log loss'))
    return { percent: false, digits: 4, suffix: '', note: 'nats, lower is better', header: '' };
  if (t === 'auc')
    return { percent: false, digits: 3, suffix: '', note: '0–1, 0.5 = chance', header: '' };
  if (/\br\b|net r/.test(t))
    return {
      percent: false,
      digits: 2,
      suffix: ' R',
      note: '',
      header: t.includes('(r)') ? '' : ' (R)',
    };
  if (/rows|trades/.test(t)) return { percent: false, digits: 0, suffix: '', note: '', header: '' };
  return { percent: false, digits: 4, suffix: '', note: '', header: '' };
}
