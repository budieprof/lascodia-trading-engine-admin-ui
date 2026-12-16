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
import type { Subscription } from 'rxjs';
import type { EChartsOption } from 'echarts';

import type { ResearchSearchSession } from '../../types/models.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  IDLE,
  LOADING,
  type PanelState,
  envelopeState,
  failureState,
} from '../../model/panel-state';
import { num, paramsText, proposalsByFold } from '../../model/models-logic';
import { prefersReducedMotion, searchHistoryChart } from '../../model/w5-charts';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { foldLabel } from '../../model/studio-format';
import { StudioFoldPipe } from '../studio-pipes';

/**
 * A run's search history (`GET runs/{id}/searches`): every adaptive (halving / tpe) and grid / random session with its
 * budget, stopping rule, objective and winner rule, and every proposal per outer fold and rung — failed proposals
 * kept and shown (the search continued past them). Loaded when opened.
 */
@Component({
  selector: 'app-rs-search-history',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent, ChartCardComponent, StudioFoldPipe],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    <app-rs-panel-state
      [state]="state()"
      emptyText="This run recorded no search (no learner declares one)."
      loadingText="Loading the search history…"
      (retry)="load()"
    />
    @for (s of state().data ?? []; track s.id) {
      <details class="panel" [attr.data-testid]="'rs-search-' + s.id">
        <summary>
          <code>{{ s.candidateKey }}</code> · {{ s.mode }} · budget {{ s.budget }} ·
          {{ s.proposals }} proposal(s)
          @if (s.failedProposals) {
            <span class="badge badge--warn">{{ s.failedProposals }} failed</span>
          }
        </summary>
        <dl class="kv">
          <dt>Learner</dt>
          <dd>{{ s.learnerId }} ({{ s.learnerType }}) on {{ s.featureSet }}</dd>
          <dt>Objective</dt>
          <dd>{{ s.objective }}</dd>
          <dt>Stopping rule</dt>
          <dd>{{ s.stoppingRule }}</dd>
          <dt>Winner rule</dt>
          <dd>{{ s.reportedWinnerRule }}</dd>
          <dt>Reported winner</dt>
          <dd>
            <code>{{ paramsText(s.reportedWinnerJson) }}</code>
          </dd>
        </dl>
        @if (chartOf()[s.id]; as o) {
          <app-chart-card
            [title]="'Proposals of ' + s.candidateKey"
            alt="Each proposal's inner-validation score in order (fold, rung, sequence; lower is better); winners as pins, failed proposals as crosses on the axis floor. The tables below list every proposal."
            [options]="o"
            height="260px"
            [flush]="true"
            [attr.data-testid]="'rs-chart-search-' + s.id"
          />
        }
        @for (f of byFold()[s.id] ?? []; track f.fold) {
          <div
            class="scroll"
            tabindex="0"
            role="region"
            [attr.aria-label]="'Proposals of ' + foldLabel(f.fold)"
          >
            <table class="tbl">
              <caption>
                {{
                  f.fold | rsFold
                }}
                ·
                {{
                  f.proposals.length
                }}
                proposal(s)
                @if (f.failed) {
                  · {{ f.failed }} failed
                }
                @if (f.winner; as w) {
                  · winner #{{ w.sequence }}
                } @else {
                  · no winner marked
                }
              </caption>
              <thead>
                <tr>
                  <th scope="col" class="n">#</th>
                  <th scope="col" class="n">Rung</th>
                  <th scope="col">Parameters</th>
                  <th scope="col" class="n">Resource share</th>
                  <th scope="col" class="n">Inner score (lower is better)</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="n">Elapsed</th>
                </tr>
              </thead>
              <tbody>
                @for (p of f.proposals; track p.sequence) {
                  <tr [class.win]="p.isWinner" [class.bad]="p.status === 'failed'">
                    <td class="n">{{ p.sequence }}</td>
                    <td class="n">{{ p.rung }}</td>
                    <td>
                      <code>{{ paramsText(p.parametersJson) }}</code>
                    </td>
                    <td class="n">{{ num(p.resourceShare, 2) }}</td>
                    <td class="n">{{ num(p.score, 5) }}</td>
                    <td>
                      {{ p.status }}
                      @if (p.isWinner) {
                        <span class="badge badge--ok">winner</span>
                      }
                      @if (p.error) {
                        <div class="err small">{{ p.error }}</div>
                      }
                    </td>
                    <td class="n">{{ p.elapsedMs }} ms</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </details>
    }
    <p class="muted small">
      Adaptive proposals are scored on inner validation folds of the fit rows only (log loss, MSE or
      1 − Spearman); the winner is refit on all fit rows and then calibrated and tested like any
      candidate. Grid / random variants are scored on the outer test folds — exploratory, with a
      selection-bias note in the run summary.
    </p>
  `,
})
export class SearchHistoryComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly runId = input.required<number>();
  /** Loads only once opened. */
  readonly active = input(false);

  readonly state = signal<PanelState<ResearchSearchSession[]>>(IDLE);
  readonly byFold = computed(() => {
    const out: Record<number, ReturnType<typeof proposalsByFold>> = {};
    for (const s of this.state().data ?? []) out[s.id] = proposalsByFold(s);
    return out;
  });
  private readonly animate = !prefersReducedMotion();
  readonly chartOf = computed(() => {
    const out: Record<number, EChartsOption | null> = {};
    for (const s of this.state().data ?? [])
      out[s.id] = searchHistoryChart(s, { animate: this.animate });
    return out;
  });
  readonly num = num;
  readonly foldLabel = foldLabel;
  readonly paramsText = paramsText;
  private sub: Subscription | null = null;
  private loadedFor: number | null = null;

  constructor() {
    effect(() => {
      const id = this.runId();
      const on = this.active();
      untracked(() => {
        if (on && this.loadedFor !== id) this.load();
      });
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  load(): void {
    const id = this.runId();
    this.loadedFor = id;
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api.searches(id).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The search history could not be read.')),
      error: (e: unknown) =>
        this.state.set(failureState(e, 'The search history could not be read.')),
    });
  }
}
