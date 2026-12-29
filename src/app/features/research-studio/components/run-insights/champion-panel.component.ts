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

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type { ResearchStudyTrial } from '../../research-studio.types';
import type { ChampionComparison } from '../../types/models.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  IDLE,
  LOADING,
  type PanelState,
  envelopeState,
  failureState,
} from '../../model/panel-state';
import { num } from '../../model/models-logic';
import {
  championBrierChart,
  championDeltaChart,
  prefersReducedMotion,
} from '../../model/w5-charts';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';

/**
 * The trial against the platform's champion model (`GET trials/{id}/champion`): the champion's logged predictions on
 * the SAME bars, scored on the study's label (aggregates only), with the paired Brier delta and its interval — or the
 * engine's reason it cannot be compared. Information only: nothing here promotes anything.
 */
@Component({
  selector: 'app-rs-champion-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective, PanelStateComponent, ChartCardComponent],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    @if (symbols().length > 1) {
      <label class="field">
        Symbol
        <select
          class="input"
          [appSelectValue]="symbol() ?? ''"
          (change)="pickSymbol($any($event.target).value)"
        >
          <option value="">primary</option>
          @for (s of symbols(); track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
    }
    <app-rs-panel-state
      [state]="state()"
      emptyText="No comparison answer."
      loadingText="Pairing with the platform champion…"
      (retry)="load()"
    />
    @if (state().data; as c) {
      <div data-testid="rs-champion">
        @if (!c.available) {
          <p class="note note--warn" role="status">
            Not comparable: {{ c.reason ?? 'the engine gave no reason' }}
          </p>
        } @else {
          <dl class="kv">
            <dt>Champion model</dt>
            <dd>#{{ c.championModelId ?? '—' }} on {{ c.symbol }} {{ c.timeframe }}</dd>
            <dt>Matched decisions</dt>
            <dd>{{ c.matchedDecisions }}</dd>
          </dl>
          <div class="charts2">
            @if (brierOptions(); as o) {
              <app-chart-card
                title="Brier on the matched decisions"
                alt="Brier of this trial and of the platform champion on the same decisions (lower is better); the table below has the values."
                [options]="o"
                height="200px"
                [flush]="true"
                data-testid="rs-chart-champion-brier"
              />
            }
            @if (deltaOptions(); as o) {
              <app-chart-card
                title="Delta with its interval"
                alt="Brier delta, this trial minus the champion, with its 95% interval and the zero line; below zero means this trial is better."
                [options]="o"
                height="200px"
                [flush]="true"
                data-testid="rs-chart-champion-delta"
              />
            }
          </div>
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Brier scores on matched decisions"
          >
            <table class="tbl">
              <caption> Brier on the matched decisions (lower is better) </caption>
              <thead>
                <tr>
                  <th scope="col">This trial</th>
                  <th scope="col">Champion</th>
                  <th scope="col">Delta (trial − champion)</th>
                  <th scope="col">95% interval</th>
                  <th scope="col">Outcome</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="n">{{ num(c.studioBrier, 5) }}</td>
                  <td class="n">{{ num(c.championBrier, 5) }}</td>
                  <td class="n">{{ num(c.brierDelta, 5) }}</td>
                  <td>[{{ num(c.ciLow, 5) }}, {{ num(c.ciHigh, 5) }}]</td>
                  <td>
                    <strong>{{ c.outcome }}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        }
        <p class="muted small">{{ c.note }}</p>
      </div>
    }
  `,
})
export class ChampionPanelComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly trial = input.required<ResearchStudyTrial>();
  readonly active = input(false);
  /** The run's symbols (pooled studies compare one symbol at a time). */
  readonly symbols = input<readonly string[]>([]);

  readonly state = signal<PanelState<ChampionComparison>>(IDLE);
  readonly symbol = signal<string | null>(null);
  readonly num = num;
  private readonly animate = !prefersReducedMotion();
  readonly brierOptions = computed(() => {
    const c = this.state().data;
    return c ? championBrierChart(c, { animate: this.animate }) : null;
  });
  readonly deltaOptions = computed(() => {
    const c = this.state().data;
    return c ? championDeltaChart(c, { animate: this.animate }) : null;
  });
  private sub: Subscription | null = null;
  private loadedFor: string | null = null;

  constructor() {
    effect(() => {
      const id = this.trial().id;
      const on = this.active();
      untracked(() => {
        if (on && this.loadedFor !== `${id}|${this.symbol() ?? ''}`) this.load();
      });
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  pickSymbol(s: string): void {
    this.symbol.set(s || null);
    this.load();
  }

  load(): void {
    const id = this.trial().id;
    this.loadedFor = `${id}|${this.symbol() ?? ''}`;
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api.champion(id, this.symbol()).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The champion comparison could not be made.')),
      error: (e: unknown) =>
        this.state.set(failureState(e, 'The champion comparison could not be made.')),
    });
  }
}
