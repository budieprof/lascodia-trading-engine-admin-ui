import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utcDate } from '@features/portfolio-intelligence/model/pi-logic';

import {
  decimalEquals,
  decimalSum,
  decimalText,
  pctText,
  replayBody,
  replayProblems,
  sideCost,
  type ReplayDraft,
} from '../../model/execution-logic';
import { ExecutionApiService } from '../../services/execution-api.service';
import { COST_COMPONENTS, type CostReplayReport } from '../../types/execution.types';

/**
 * The cost-only diagnostic replay (`POST replays/cost-assumptions`, smx.read — a DRY RUN: it writes nothing). The
 * strategy's actual fills of a window, each with its gross result held fixed, priced under two cost sources — an evidence
 * run's cost model, the chains' own research assumption, or what the fills really cost — and the change in net result
 * decomposed exactly by component. It answers an accounting question only: rejections and partial fills change WHICH
 * trades occur and are not in it.
 */
@Component({
  selector: 'app-ei-replay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PanelStateComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Cost-assumption replay</h2>
    </div>
    <p class="notice notice--info" role="note" data-testid="ei-rp-dry-run">
      <span
        >A dry run: the replay is computed on the fly and writes nothing — no strategy, cost model
        or record changes.</span
      >
    </p>
    <form class="panel" (ngSubmit)="run()" aria-labelledby="ei-rp-form-h" data-testid="ei-rp-form">
      <h3 id="ei-rp-form-h">What to replay</h3>
      <div class="row">
        <label class="col">
          Strategy id
          <input
            class="input"
            name="strategy"
            inputmode="numeric"
            [(ngModel)]="draft.strategyId"
            data-testid="ei-rp-strategy"
          />
        </label>
        <label class="col">
          Symbol
          <input
            class="input"
            name="symbol"
            maxlength="20"
            [(ngModel)]="draft.symbol"
            data-testid="ei-rp-symbol"
          />
        </label>
        <label class="col">
          From (UTC)
          <input
            class="input"
            type="datetime-local"
            name="from"
            [(ngModel)]="draft.from"
            data-testid="ei-rp-from"
          />
        </label>
        <label class="col">
          To (UTC)
          <input
            class="input"
            type="datetime-local"
            name="to"
            [(ngModel)]="draft.to"
            data-testid="ei-rp-to"
          />
        </label>
      </div>
      <div class="row">
        <label class="col">
          Earlier: backtest id (empty = the chains' own research assumption)
          <input
            class="input"
            name="earlier"
            inputmode="numeric"
            [(ngModel)]="draft.earlier"
            data-testid="ei-rp-earlier"
          />
        </label>
        <label class="col">
          Updated: backtest id (empty = what the fills really cost)
          <input
            class="input"
            name="updated"
            inputmode="numeric"
            [(ngModel)]="draft.updated"
            data-testid="ei-rp-updated"
          />
        </label>
        <label class="col">
          As of (UTC)
          <input class="input" type="datetime-local" name="asOf" [(ngModel)]="draft.asOf" />
        </label>
      </div>
      @for (p of problems(); track p) {
        <p class="small bad" role="alert">{{ p }}</p>
      }
      <button type="submit" class="btn btn-sm btn-primary" data-testid="ei-rp-run">
        Replay (writes nothing)
      </button>
    </form>

    <app-rs-panel-state [state]="state()" (retry)="run()" />
    @if (state().data; as r) {
      <section class="panel" aria-labelledby="ei-rp-res-h" data-testid="ei-rp-result">
        <h3 id="ei-rp-res-h">
          Strategy #{{ r.strategyId }} · {{ r.symbol }} · {{ date(r.fromUtc) }} –
          {{ date(r.toUtc) }}
        </h3>
        <p class="small">
          {{ r.chainsConsidered }} chain(s) considered · unit {{ r.unit }} · earlier:
          {{ r.earlierSource }} ({{ r.earlierKeys.join(', ') || 'no key' }}) · updated:
          {{ r.updatedSource }} ({{ r.updatedKeys.join(', ') || 'no key' }})
        </p>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="The two sides">
          <table class="tbl" data-testid="ei-rp-sides">
            <caption class="sr-only">
              The same decisions and gross results under the two cost sources
            </caption>
            <thead>
              <tr>
                <th scope="col">Side</th>
                <th scope="col">Decisions</th>
                <th scope="col">Gross</th>
                @for (c of components; track c) {
                  <th scope="col">{{ c }}</th>
                }
                <th scope="col">Cost</th>
                <th scope="col">Net</th>
              </tr>
            </thead>
            <tbody>
              @for (s of [r.replay.earlier, r.replay.updated]; track $index) {
                <tr>
                  <th scope="row">{{ s.label }}</th>
                  <td>{{ s.decisions }}</td>
                  <td>{{ s.gross }}</td>
                  @for (c of components; track c) {
                    <td>{{ cost(s.costByComponent, c) ?? '—' }}</td>
                  }
                  <td>{{ s.cost }}</td>
                  <td>{{ s.net }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <h4>Change, by component (updated − earlier)</h4>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Change by component">
          <table class="tbl" data-testid="ei-rp-deltas">
            <caption class="sr-only">
              How much of the change in net result each component is
            </caption>
            <thead>
              <tr>
                <th scope="col">Component</th>
                <th scope="col">Earlier</th>
                <th scope="col">Updated</th>
                <th scope="col">Change</th>
                <th scope="col">Share of the net change</th>
              </tr>
            </thead>
            <tbody>
              @for (d of r.replay.components; track d.component) {
                <tr [attr.data-testid]="'ei-rp-delta-' + d.component">
                  <th scope="row">{{ d.component }}</th>
                  <td>{{ d.earlier }}</td>
                  <td>{{ d.updated }}</td>
                  <td>{{ d.delta }}</td>
                  <td>{{ d.shareOfNetChange === null ? '—' : pct(d.shareOfNetChange) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p
          class="notice"
          [class]="'notice notice--' + (check().exact ? 'ok' : 'bad')"
          role="status"
          data-testid="ei-rp-check"
        >
          <span>
            Net change {{ r.replay.netChange }}; − Σ component changes = {{ check().minusSum }}:
            {{ check().exact ? 'decomposed exactly' : 'NOT decomposed exactly' }}. The engine
            reports
            {{ r.replay.exactlyDecomposed ? 'exactly decomposed' : 'NOT exactly decomposed' }}.
          </span>
        </p>
        @if (r.replay.excludedDecisions.length) {
          <details>
            <summary>{{ r.replay.excludedDecisions.length }} decision(s) excluded</summary>
            <ul class="plain">
              @for (x of r.replay.excludedDecisions; track $index) {
                <li class="small">{{ x }}</li>
              }
            </ul>
          </details>
        }
        @for (n of [...r.notes, ...r.replay.limitations]; track $index) {
          <p class="small muted">{{ n }}</p>
        }
      </section>
    }
  `,
})
export class EiReplayPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly components = COST_COMPONENTS;
  readonly date = utcDate;
  readonly pct = pctText;
  readonly cost = sideCost;
  draft: ReplayDraft = {
    strategyId: '',
    symbol: '',
    from: '',
    to: '',
    earlier: '',
    updated: '',
    asOf: '',
  };
  readonly problems = signal<string[]>([]);
  readonly state = signal<PanelState<CostReplayReport>>(IDLE);
  /** − Σ component deltas, exactly, against the net change (the engine's own check is shown beside). */
  readonly check = computed(() => {
    const r = this.state().data?.replay;
    if (!r) return { exact: false, minusSum: '—' };
    const minus = -decimalSum(r.components.map((c) => c.delta));
    return { exact: decimalEquals(minus, r.netChange), minusSum: decimalText(minus) };
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.draft.strategyId = q?.get('strategyId') ?? '';
    this.draft.symbol = q?.get('symbol') ?? '';
  }

  run(): void {
    const p = replayProblems(this.draft);
    this.problems.set(p);
    if (p.length) return;
    this.state.set(LOADING);
    this.api.replay(replayBody(this.draft)).subscribe({
      // -14 = the strategy / a backtest is not found, or nothing to replay (the engine's words); -11 = invalid.
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the replay.', () => false)),
      error: (e) => this.state.set(failureState(e, 'Could not run the replay.')),
    });
  }
}
