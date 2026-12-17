import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  canCompareStatistics,
  clockLabel,
  positiveId,
  statisticAvailability,
  utc,
} from '../../model/pi-logic';
import { PiApiService } from '../../services/pi-api.service';
import type { PortfolioStatisticDto } from '../../types/pi.types';

/**
 * One statistic with its provenance (FR-P03): population, denominator (and its count), units, currency, the clock it
 * is aggregated on, the missing-data treatment, the window and the availability of its periods — a genuine zero is
 * "observed", never confused with an unavailable feed, a disabled strategy, a strategy that did not exist yet or a
 * period before capture. "Compare with" applies the engine's comparison rule (`StatisticProvenance.CanCompare`): a
 * refused comparison shows every mismatch, and no side-by-side value is offered.
 */
@Component({
  selector: 'app-pi-statistic',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-stat-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a statistic id.
        <a routerLink="/portfolio-intelligence">Back</a>
      </div>
    } @else {
      <section class="panel" aria-labelledby="pi-stat-title">
        <h2 id="pi-stat-title">Statistic #{{ id }}</h2>
        <app-rs-panel-state [state]="state()" (retry)="load()" />
        @if (state().data; as s) {
          <dl class="kv" data-testid="pi-stat-provenance">
            <dt>Name</dt>
            <dd data-testid="pi-stat-name">{{ s.name }}</dd>
            <dt>Value</dt>
            <dd data-testid="pi-stat-value">
              @if (s.value === null) {
                <span class="warn"
                  >no value{{ avail().refusal ? ' — ' + avail().refusal : '' }}</span
                >
              } @else {
                {{ s.value }} {{ s.units }}
              }
            </dd>
            <dt>Population</dt>
            <dd>{{ s.population }}</dd>
            <dt>Denominator</dt>
            <dd data-testid="pi-stat-denominator">
              {{ s.denominator }} (n = {{ s.denominatorCount }})
            </dd>
            <dt>Units</dt>
            <dd>{{ s.units }}{{ s.currency ? ' · ' + s.currency : '' }}</dd>
            <dt>Clock</dt>
            <dd data-testid="pi-stat-clock">{{ clockLabel(s.clock, s.clockDescription) }}</dd>
            <dt>Missing data</dt>
            <dd data-testid="pi-stat-missing">{{ s.missingTreatment }}</dd>
            <dt>Window</dt>
            <dd>
              {{
                s.windowFromUtc
                  ? utc(s.windowFromUtc) + ' → ' + utc(s.windowToUtc)
                  : 'no window declared'
              }}
            </dd>
            <dt>Account / comparison</dt>
            <dd>
              @if (s.tradingAccountId) {
                <a
                  [routerLink]="[
                    '/portfolio-intelligence/accounts',
                    s.tradingAccountId,
                    'timeline',
                  ]"
                  >Account #{{ s.tradingAccountId }}</a
                >
              }
              @if (s.comparisonId) {
                ·
                <a [routerLink]="['/portfolio-intelligence/comparisons', s.comparisonId]"
                  >Comparison #{{ s.comparisonId }}</a
                >
              }
              @if (!s.tradingAccountId && !s.comparisonId) {
                —
              }
            </dd>
            <dt>Objective version</dt>
            <dd>v{{ s.objectiveVersion }}</dd>
            <dt>Computed</dt>
            <dd>
              {{ utc(s.computedAtUtc)
              }}{{ s.computationId ? ' · computation #' + s.computationId : '' }}
            </dd>
          </dl>
          <h3>Periods by availability</h3>
          @if (avail().counts; as c) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-stat-availability">
                <thead>
                  <tr>
                    <th scope="col">Observed</th>
                    <th scope="col">of which genuine zero</th>
                    <th scope="col">Feed unavailable</th>
                    <th scope="col">Strategy disabled</th>
                    <th scope="col">Did not exist yet</th>
                    <th scope="col">Before capture</th>
                    <th scope="col">Missing / total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{{ c.observed }}</td>
                    <td>{{ c.genuineZero }}</td>
                    <td>{{ c.feedUnavailable }}</td>
                    <td>{{ c.strategyDisabled }}</td>
                    <td>{{ c.notYetExisting }}</td>
                    <td>{{ c.beforeCapture }}</td>
                    <td>{{ c.missing }} / {{ c.total }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small">The engine stored no period availability for this statistic.</p>
          }
        }
      </section>

      @if (state().data) {
        <section class="panel" aria-labelledby="pi-stat-cmp">
          <h2 id="pi-stat-cmp">Compare with another statistic</h2>
          <p class="muted small">
            Two statistics are comparable only on the same clock, population, units, currency,
            denominator, missing-data treatment and window. Otherwise the comparison is refused with
            every mismatch named.
          </p>
          <form class="filters" (submit)="$event.preventDefault(); compare()">
            <label>
              Statistic id
              <input
                class="input"
                name="other"
                inputmode="numeric"
                [ngModel]="otherId()"
                (ngModelChange)="otherId.set($event ?? '')"
                data-testid="pi-stat-other"
              />
            </label>
            <button
              type="submit"
              class="btn btn-sm"
              [disabled]="!otherValid()"
              data-testid="pi-stat-compare"
            >
              Compare
            </button>
          </form>
          <app-rs-panel-state [state]="other()" (retry)="compare()" />
          @if (verdict(); as v) {
            @if (v.allowed) {
              <p class="notice notice--ok" role="status" data-testid="pi-stat-verdict">
                Comparable: {{ state().data!.name }} = {{ state().data!.value }} vs
                {{ other().data!.name }} = {{ other().data!.value }} ({{ state().data!.units }}).
              </p>
            } @else {
              <div class="notice notice--bad" role="alert" data-testid="pi-stat-refusal">
                <div>
                  <strong>{{ v.refusalReason }}</strong>
                  <ul class="small">
                    @for (m of v.mismatches; track $index) {
                      <li>{{ m }}</li>
                    }
                  </ul>
                </div>
              </div>
            }
          }
        </section>
      }
    }
  `,
})
export class PiStatisticPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly route = inject(ActivatedRoute);

  readonly utc = utc;
  readonly clockLabel = clockLabel;
  raw = '';
  id: number | null = null;

  readonly state = signal<PanelState<PortfolioStatisticDto>>(LOADING);
  readonly other = signal<PanelState<PortfolioStatisticDto>>(IDLE);
  readonly otherId = signal('');
  readonly otherValid = computed(() => positiveId(String(this.otherId()).trim()) !== null);
  readonly avail = computed(() => {
    const s = this.state().data;
    return s ? statisticAvailability(s) : { counts: null, refusal: null };
  });
  readonly verdict = computed(() => {
    const a = this.state().data;
    const b = this.other().data;
    return a && b && this.other().status === 'ready' ? canCompareStatistics(a, b) : null;
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    this.load();
  }

  load(): void {
    if (this.id === null) return;
    this.state.set(LOADING);
    this.api.statistic(this.id).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the statistic.')),
      error: (e) => this.state.set(failureState(e, 'Could not load the statistic.')),
    });
  }

  compare(): void {
    const id = positiveId(String(this.otherId()).trim());
    if (id === null) return;
    this.other.set(LOADING);
    this.api.statistic(id).subscribe({
      next: (r) => this.other.set(envelopeState(r, 'The engine refused the statistic.')),
      error: (e) => this.other.set(failureState(e, 'Could not load the statistic.')),
    });
  }
}
