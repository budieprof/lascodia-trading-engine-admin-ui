import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { FormsModule } from '@angular/forms';

import type { PredictionRow } from '../../research-studio.types';
import { fmt } from '../../research-studio.logic';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';

type Filter = 'all' | 'errors' | 'falsePositives' | 'falseNegatives' | 'taken';
const PAGE = 100;

/**
 * A trial's out-of-sample predictions (plan §1 "Selecting an error opens the corresponding prediction and bar"):
 * per decision the fold, raw and calibrated probability, the label and its outcome, and the replay decision at the
 * threshold. Filter to the errors and open any row's bar in the inspector.
 */
@Component({
  selector: 'app-rs-predictions-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, StudioFoldPipe, StudioRPipe],
  template: `
    <div class="bar" role="group" aria-label="Filter predictions">
      <label
        >Show
        <select
          class="input"
          [ngModel]="filter()"
          (ngModelChange)="filter.set($event); page.set(0)"
        >
          <option value="all">every prediction</option>
          <option value="errors">errors at the threshold</option>
          <option value="falsePositives">taken but lost (label 0)</option>
          <option value="falseNegatives">skipped but won (label 1)</option>
          <option value="taken">taken</option>
        </select>
      </label>
      <label
        >Fold
        <select
          class="input"
          [ngModel]="fold()"
          (ngModelChange)="fold.set($event === '' ? null : +$event); page.set(0)"
        >
          <option value="">all</option>
          @for (f of folds(); track f) {
            <option [value]="f">{{ f | rsFold: 'n' }}</option>
          }
        </select>
      </label>
      <span class="muted small" role="status"
        >{{ filtered().length }} of {{ rows().length }} loaded
        @if (total() > rows().length) {
          (trial has {{ total() }})
        }
      </span>
      @if (total() > rows().length) {
        <button type="button" class="link" (click)="loadMore.emit()">Load more</button>
      }
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="Predictions table">
      <table class="tbl">
        <caption class="sr-only">
          Out-of-sample predictions of
          {{
            trialKey()
          }}
          at threshold
          {{
            threshold()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Decision (UTC)</th>
            @if (pooled()) {
              <th scope="col">Symbol</th>
            }
            <th scope="col" class="num">Fold</th>
            <th scope="col" class="num">Raw (probability 0–1)</th>
            <th scope="col" class="num">Calibrated (probability 0–1)</th>
            <th scope="col">Decision (at {{ threshold() }})</th>
            <th scope="col">Label</th>
            <th scope="col">Outcome</th>
            <th scope="col" class="num">Net R (R)</th>
            <th scope="col"><span class="sr-only">Bar</span></th>
          </tr>
        </thead>
        <tbody>
          @for (r of pageRows(); track r.decisionTimeUtc + (r.symbol ?? '')) {
            @let take = r.calibrated >= threshold();
            <tr [class.err]="take !== (r.label === 1)">
              <th scope="row">{{ r.decisionTimeUtc | rsUtc: 'd MMM y, HH:mm' }}</th>
              @if (pooled()) {
                <td>{{ r.symbol ?? '—' }}</td>
              }
              <td class="num">{{ r.fold | rsFold: 'n' }}</td>
              <td class="num">{{ fmt(r.raw, 4) }}</td>
              <td class="num">{{ fmt(r.calibrated, 4) }}</td>
              <td>{{ take ? 'take' : 'skip' }}</td>
              <td>{{ r.label }}</td>
              <td>{{ r.outcome }}</td>
              <td class="num">{{ r.netR | rsR }}</td>
              <td>
                <button type="button" class="link" (click)="openBar.emit(r)">Inspect bar</button>
              </td>
            </tr>
          } @empty {
            <tr>
              <td colspan="10" class="muted">
                {{ loading() ? 'Loading predictions…' : 'No prediction matches.' }}
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (pages() > 1) {
      <nav class="pager" aria-label="Prediction pages">
        <button type="button" class="link" [disabled]="page() === 0" (click)="page.set(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() + 1 }} of {{ pages() }}</span>
        <button
          type="button"
          class="link"
          [disabled]="page() >= pages() - 1"
          (click)="page.set(page() + 1)"
        >
          Next
        </button>
      </nav>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        font-size: 0.82rem;
      }
      .num {
        text-align: right;
      }
      .tbl thead th {
        position: sticky;
        top: 0;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        word-break: keep-all;
      }
      .scroll:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .bar {
        display: flex;
        gap: 10px;
        align-items: flex-end;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }
      .bar label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.78rem;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 6px;
        background: transparent;
        color: inherit;
      }
      .scroll {
        max-height: 360px;
        max-width: 100%;
        overflow: auto;
        contain: inline-size;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 2px 6px;
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .tbl tr.err th::before {
        content: '✕ ';
        color: var(--loss);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.76rem;
      }
      .pager {
        display: flex;
        gap: 10px;
        align-items: center;
        margin-top: 4px;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.78rem;
      }
      .link:disabled {
        color: var(--text-tertiary);
        cursor: default;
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
export class PredictionsTableComponent {
  readonly fmt = fmt;

  readonly rows = input.required<readonly PredictionRow[]>();
  readonly total = input(0);
  readonly threshold = input(0.6);
  readonly trialKey = input('');
  readonly loading = input(false);
  readonly openBar = output<PredictionRow>();
  readonly loadMore = output<void>();

  readonly filter = signal<Filter>('all');
  readonly fold = signal<number | null>(null);
  readonly page = signal(0);

  readonly pooled = computed(() => this.rows().some((r) => !!r.symbol));
  readonly folds = computed(() =>
    [...new Set(this.rows().map((r) => r.fold))].sort((a, b) => a - b),
  );
  readonly filtered = computed(() => {
    const thr = this.threshold();
    const f = this.filter();
    const fold = this.fold();
    return this.rows().filter((r) => {
      if (fold != null && r.fold !== fold) return false;
      const take = r.calibrated >= thr;
      switch (f) {
        case 'errors':
          return take !== (r.label === 1);
        case 'falsePositives':
          return take && r.label === 0;
        case 'falseNegatives':
          return !take && r.label === 1;
        case 'taken':
          return take;
        default:
          return true;
      }
    });
  });
  readonly pages = computed(() => Math.max(1, Math.ceil(this.filtered().length / PAGE)));
  readonly pageRows = computed(() =>
    this.filtered().slice(this.page() * PAGE, (this.page() + 1) * PAGE),
  );
}
