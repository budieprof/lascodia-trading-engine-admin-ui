import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Subscription } from 'rxjs';
import type { EChartsOption } from 'echarts';

import type { ResearchStudyRun } from '../../research-studio.types';
import type { SignificanceReport } from '../../types/models.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  IDLE,
  LOADING,
  type PanelState,
  envelopeState,
  failureState,
} from '../../model/panel-state';
import { comparisonVerdict, num } from '../../model/models-logic';
import {
  prefersReducedMotion,
  significanceComparisonsChart,
  significanceTrialsChart,
} from '../../model/w5-charts';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';

/**
 * Multiple testing (W5): the deflated Sharpe ratio of every candidate against N = max(run candidates, the
 * organisation's census) and the Holm-adjusted comparison family with Bonferroni-level intervals. `GET
 * runs/{id}/significance` recomputes against the census NOW; the run summary's copy is what it was at run time — both
 * are shown, labelled, so a growing census (more trials tried since) is visible.
 */
@Component({
  selector: 'app-rs-significance-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, PanelStateComponent, ChartCardComponent],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    <app-rs-panel-state
      [state]="state()"
      emptyText="No significance report for this run."
      loadingText="Recomputing against the census…"
      (retry)="load()"
    />
    @if (state().data; as s) {
      <ng-container
        *ngTemplateOutlet="report; context: { $implicit: s, label: 'Now (against today’s census)' }"
      />
    }
    @if (run().summary?.significance; as atRun) {
      <details>
        <summary>At run time (as recorded in the run summary)</summary>
        <ng-container
          *ngTemplateOutlet="report; context: { $implicit: atRun, label: 'At run time' }"
        />
      </details>
    }
    <ng-template #report let-s let-label="label">
      <div
        class="panel"
        [attr.data-testid]="label.startsWith('Now') ? 'rs-significance-now' : 'rs-significance-run'"
      >
        <h4>{{ label }}</h4>
        <dl class="kv">
          <dt>Trials N</dt>
          <dd>
            {{ s.trialsN }} <span class="muted small">({{ s.trialsNSource }})</span>
          </dd>
          <dt>Comparison family</dt>
          <dd>{{ s.comparisonFamily }} comparison(s) at α = {{ s.alpha }}</dd>
          <dt>Method</dt>
          <dd class="small">{{ s.method }}</dd>
        </dl>
        @let ch = chartsFor(s);
        @if (ch?.trials; as o) {
          <app-chart-card
            [title]="label + ': deflated and probabilistic Sharpe'"
            alt="Deflated Sharpe and probabilistic Sharpe per candidate, with the 0.95 line; the table below has every value."
            [options]="o"
            height="240px"
            [flush]="true"
            [attr.data-testid]="label.startsWith('Now') ? 'rs-chart-dsr-now' : 'rs-chart-dsr-run'"
          />
        }
        <div
          class="scroll"
          tabindex="0"
          role="region"
          [attr.aria-label]="label + ': deflated Sharpe per candidate'"
        >
          <table class="tbl">
            <caption>
              Deflated Sharpe per candidate (per-trade Sharpe of the replay)
            </caption>
            <thead>
              <tr>
                <th scope="col">Candidate</th>
                <th scope="col" class="n">Trades</th>
                <th scope="col" class="n">Sharpe / trade</th>
                <th scope="col" class="n">Skew</th>
                <th scope="col" class="n">Kurtosis</th>
                <th scope="col" class="n">N</th>
                <th scope="col" class="n">Expected max Sharpe</th>
                <th scope="col" class="n">PSR</th>
                <th scope="col" class="n">Deflated Sharpe</th>
              </tr>
            </thead>
            <tbody>
              @for (t of s.trials; track t.key) {
                <tr>
                  <th scope="row">
                    <code>{{ t.key }}</code>
                  </th>
                  <td class="n">{{ t.trades }}</td>
                  <td class="n">{{ num(t.sharpePerTrade) }}</td>
                  <td class="n">{{ num(t.skewness, 2) }}</td>
                  <td class="n">{{ num(t.kurtosis, 2) }}</td>
                  <td class="n">{{ t.trialsN }}</td>
                  <td class="n">{{ num(t.expectedMaxSharpe) }}</td>
                  <td class="n">{{ num(t.probabilisticSharpe) }}</td>
                  <td class="n">
                    <strong>{{ num(t.deflatedSharpe) }}</strong>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="9" class="muted">No candidate traded.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (ch?.comparisons; as o) {
          <app-chart-card
            [title]="label + ': Holm-adjusted intervals'"
            alt="Brier delta of each comparison with its Holm-adjusted interval and the zero line (an interval crossing zero is no evidence); the table below has every value."
            [options]="o"
            height="200px"
            [flush]="true"
            [attr.data-testid]="label.startsWith('Now') ? 'rs-chart-holm-now' : 'rs-chart-holm-run'"
          />
        }
        <div
          class="scroll"
          tabindex="0"
          role="region"
          [attr.aria-label]="label + ': adjusted comparisons'"
        >
          <table class="tbl">
            <caption>
              Paired comparisons, Holm-adjusted (Brier delta = candidate − control; negative is
              better)
            </caption>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">Control → candidate</th>
                <th scope="col" class="n">Rows</th>
                <th scope="col" class="n">Delta</th>
                <th scope="col" class="n">p</th>
                <th scope="col" class="n">Holm p</th>
                <th scope="col">Adjusted interval</th>
                <th scope="col">Verdict</th>
              </tr>
            </thead>
            <tbody>
              @for (c of s.comparisons; track $index) {
                <tr>
                  <td>{{ c.learnerId }}</td>
                  <td>{{ c.controlSet }} → {{ c.candidateSet }}</td>
                  <td class="n">{{ c.rows }}</td>
                  <td class="n">{{ num(c.pooledDelta, 5) }}</td>
                  <td class="n">{{ num(c.pValue, 4) }}</td>
                  <td class="n">{{ num(c.holmAdjustedP, 4) }}</td>
                  <td>[{{ num(c.adjustedCiLow, 5) }}, {{ num(c.adjustedCiHigh, 5) }}]</td>
                  <td>
                    <span class="badge" [class.badge--ok]="c.significantAfterAdjustment">{{
                      c.significantAfterAdjustment ? 'significant' : 'not significant'
                    }}</span>
                    <div class="small">{{ verdict(c) }}</div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8" class="muted">No comparison family (one feature set).</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </ng-template>
  `,
})
export class SignificancePanelComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly run = input.required<ResearchStudyRun>();
  readonly active = input(false);

  readonly state = signal<PanelState<SignificanceReport>>(IDLE);
  readonly num = num;
  readonly verdict = comparisonVerdict;
  private readonly animate = !prefersReducedMotion();
  /** Chart options per report (now and at run time), built once per report object so the charts keep their identity. */
  private readonly charts = computed(() => {
    const m = new Map<
      SignificanceReport,
      { trials: EChartsOption | null; comparisons: EChartsOption | null }
    >();
    for (const r of [this.state().data, this.run().summary?.significance ?? null]) {
      if (r && !m.has(r))
        m.set(r, {
          trials: significanceTrialsChart(r, { animate: this.animate }),
          comparisons: significanceComparisonsChart(r, { animate: this.animate }),
        });
    }
    return m;
  });

  chartsFor(
    r: SignificanceReport,
  ): { trials: EChartsOption | null; comparisons: EChartsOption | null } | null {
    return this.charts().get(r) ?? null;
  }
  private sub: Subscription | null = null;
  private loadedFor: number | null = null;

  constructor() {
    effect(() => {
      const r = this.run();
      const on = this.active();
      untracked(() => {
        if (on && this.loadedFor !== r.id && r.status === 'Completed') this.load();
      });
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  load(): void {
    const id = this.run().id;
    this.loadedFor = id;
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api.significance(id).subscribe({
      next: (r) =>
        this.state.set(envelopeState(r, 'The significance report could not be computed.')),
      error: (e: unknown) =>
        this.state.set(failureState(e, 'The significance report could not be computed.')),
    });
  }
}
