import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiBenchmarkResultsComponent } from '../../components/pi-benchmark-results/pi-benchmark-results.component';
import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  PASS_RATE_LABEL,
  PASS_RATE_TARGET,
  benchmarkTone,
  familyScores,
  metricsOf,
  ratioText,
} from '../../model/pi-investigate';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { PortfolioBenchmarkRunDto } from '../../types/pi-investigate.types';

/** One benchmark run: per-family scores with their denominators, pass rate against the PLAN-DEFAULT bar, blocked cases. */
@Component({
  selector: 'app-pi-benchmark-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent, PiBenchmarkResultsComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-bmr-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a benchmark run id.
        <a routerLink="/portfolio-intelligence/benchmark">Benchmark</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Benchmark run #{{ id }}</h2>
        <span class="row">
          <a class="small" routerLink="/portfolio-intelligence/benchmark">Benchmark</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </span>
      </div>
      @if (state().status === 'unavailable') {
        <p class="unavailable" role="status">
          <strong>Not available yet.</strong> This engine does not serve PI-4 yet.
        </p>
      } @else if (state().status !== 'ready') {
        <app-rs-panel-state [state]="panel()" (retry)="load()" />
      }
      @if (r(); as r) {
        <section class="panel" aria-labelledby="pi-bmr-h">
          <h3 id="pi-bmr-h">
            {{ r.label }}
            <span
              class="pill"
              [class]="'pill tone-' + tone(r.status)"
              data-testid="pi-bmr-status"
              >{{ r.status }}</span
            >
          </h3>
          @if (r.statusReason) {
            <p class="small" role="status">{{ r.statusReason }}</p>
          }
          <dl class="kv small">
            <dt>Mode</dt>
            <dd>
              {{ r.mode }}{{ r.provider ? ' · ' + r.provider : ''
              }}{{ r.modelId ? ' ' + r.modelId : '' }} · prompt {{ r.promptVersion }}
            </dd>
            <dt>Suite</dt>
            <dd>
              v{{ r.suiteVersion }} <code>{{ r.suiteDigest }}</code>
            </dd>
            <dt>Budget</dt>
            <dd>
              {{ r.tokensUsed }} token(s)
              @if (r.mandateId) {
                · charged to
                <a [routerLink]="['/research-studio/intelligence/mandates', r.mandateId]"
                  >mandate #{{ r.mandateId }}</a
                >
              }
            </dd>
            <dt>Scored</dt>
            <dd data-testid="pi-bmr-scored">{{ ratio(r.casesScored, r.caseCount) }}</dd>
            <dt>Started / completed</dt>
            <dd>{{ utc(r.startedAtUtc) }} → {{ utc(r.completedAtUtc) }}</dd>
          </dl>
        </section>
        <section class="panel" aria-labelledby="pi-bmr-m" data-testid="pi-bmr-metrics">
          <h3 id="pi-bmr-m">Scores</h3>
          @if (m(); as m) {
            <p>
              Pass rate
              <strong data-testid="pi-bmr-passrate">{{
                m.passRate !== undefined ? (m.passRate * 100).toFixed(1) + ' %' : '—'
              }}</strong>
              ({{ ratio(m.passed, m.scored) }}) against the bar {{ passRateLabel }}:
              <span
                class="pill"
                [class]="'pill tone-' + ((m.passRate ?? 0) >= target ? 'ok' : 'bad')"
                >{{ (m.passRate ?? 0) >= target ? 'at or above' : 'below' }}</span
              >
              · exit {{ m.exitCriteriaMet ? 'met' : 'not met' }}
            </p>
            <p class="small">
              Action correct {{ ratio(m.actionCorrect, m.scored) }} · provisional
              {{ ratio(m.provisionalCorrect, m.provisionalChecked) }} · out-of-vocabulary
              {{ m.outOfVocabulary ?? 0 }} · blocked on RI-10 {{ m.blockedOnRi10 ?? 0
              }}{{
                (m.blockedCases?.length ?? 0) > 0 ? ' (' + m.blockedCases!.join(', ') + ')' : ''
              }}
            </p>
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Per-family scores">
              <table class="tbl" data-testid="pi-bmr-families">
                <caption class="sr-only">
                  Per-family scores with denominators
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Family</th>
                    <th scope="col">Passed / scored</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of families(); track f.family) {
                    <tr [attr.data-testid]="'pi-bmr-family-' + f.family">
                      <td>{{ f.family }}</td>
                      <td>{{ f.passed === null ? f.raw : ratio(f.passed, f.scored) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="2" class="muted">No family scored.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (m.note) {
              <p class="small muted">{{ m.note }}</p>
            }
          } @else {
            <p class="small muted">
              {{
                r.status === 'Running' ? 'Scores appear when the run ends.' : 'No scores recorded.'
              }}
            </p>
          }
        </section>
        <app-pi-benchmark-results [runId]="r.id" />
      }
    }
  `,
})
export class PiBenchmarkRunPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly passRateLabel = PASS_RATE_LABEL;
  readonly target = PASS_RATE_TARGET;
  readonly ratio = ratioText;
  readonly tone = benchmarkTone;
  readonly utc = utc;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioBenchmarkRunDto>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly r = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly m = computed(() => metricsOf(this.r()?.metrics));
  readonly families = computed(() => familyScores(this.m()));

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('benchmark').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.run(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the run.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the run.'));
      },
    });
  }
}
