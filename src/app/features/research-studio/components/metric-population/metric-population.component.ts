import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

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
      <p class="val">
        <strong>{{ value() }}</strong>
      </p>
      <p>{{ m.definition }}</p>
      @if (fraction(); as f) {
        <p class="frac">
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
          Recomputed from {{ c.rows }} stored predictions: {{ fmtNum(c.value) }} —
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
        <table class="tbl">
          <thead>
            <tr>
              <th scope="col">Reason</th>
              <th scope="col">Partition</th>
              <th scope="col">Rows</th>
            </tr>
          </thead>
          <tbody>
            @for (e of m.exclusions; track e.reason) {
              <tr>
                <td>{{ e.reason }}</td>
                <td>{{ e.partition }}</td>
                <td>{{ e.count }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
      @if (m.perFold.length) {
        <h4>Per fold</h4>
        <table class="tbl">
          <thead>
            <tr>
              <th scope="col">Fold</th>
              <th scope="col">Rows</th>
              <th scope="col">{{ m.title }}</th>
            </tr>
          </thead>
          <tbody>
            @for (f of m.perFold; track f.fold) {
              <tr>
                <td>{{ f.fold | rsFold: 'n' }}</td>
                <td>{{ f.n }}</td>
                <td>{{ fmtNum(f.value) }}</td>
              </tr>
            }
          </tbody>
        </table>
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
    fractionText(this.metric().numerator, this.metric().denominator, 6),
  );
  readonly value = computed(() => this.fmtNum(this.metric().value));

  fmtNum(v: number | null | undefined): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return Number.isInteger(v) ? String(v) : fmt(v, 6);
  }
}
