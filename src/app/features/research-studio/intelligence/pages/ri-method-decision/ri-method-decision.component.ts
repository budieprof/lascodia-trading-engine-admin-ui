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
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  FOLLOW_UP_TONE,
  FORECAST_LABEL,
  followUpSplit,
  num,
  pct,
  rowsOf,
  scoreText,
  words,
} from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { ResearchMethodDecisionDetail } from '../../types/ri-method.types';

/**
 * One recorded decision (`GET method-learning/decisions/{id}`, intel.read; a hidden one reads `-14`): what was decided and under
 * which policy, every alternative with its ranking, the context it was decided in, the budget and capacity, the three forecasts,
 * each forecast's score against its base rate (Missing and Ineligible named with their reason — never 0), the follow-ups with
 * their Missing reasons apart and, while open, why the outcome is still pending.
 */
@Component({
  selector: 'app-ri-method-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Decision #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a routerLink="/research-studio/intelligence/method/decisions">The decision population</a>
    </p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this decision."
    />
    @if (state().data; as x) {
      @let d = x.decision;
      <section class="panel" aria-labelledby="ri-mdd-h" data-testid="ri-mdd-summary">
        <h3 id="ri-mdd-h">
          {{ words(d.kind) }} <span class="pill">{{ d.role }}</span>
          <span
            class="pill"
            [class.tone-ok]="d.digestValid"
            [class.tone-bad]="!d.digestValid"
            data-testid="ri-mdd-digest"
          >
            digest {{ d.digestValid ? 'verifies' : 'does NOT verify' }}
          </span>
        </h3>
        <dl class="kv">
          <dt>Policy</dt>
          <dd>
            {{ d.policyKey }} <code class="small">{{ d.policyDigest.slice(0, 12) }}</code>{{
              d.arm
                ? ' · arm ' + d.arm + ' (assignment p = ' + (d.assignmentProbability ?? '—') + ')'
                : ''
            }}
          </dd>
          <dt>Selection</dt>
          <dd>
            rank {{ d.rank ?? '—' }} of {{ d.candidateCount ?? '—' }} · score
            {{ num(d.score, 3) }} · selection probability {{ d.selectionProbability ?? '—' }}
          </dd>
          <dt>Family · partition</dt>
          <dd>{{ d.familyKey }} · {{ d.partitionKey }}</dd>
          <dt>Market · mechanism · method</dt>
          <dd>{{ d.market }} · {{ d.mechanism }} · {{ d.method ?? '—' }}</dd>
          <dt>Question</dt>
          <dd>
            {{ d.questionType ?? '—'
            }}{{ d.difficulty !== null ? ' · difficulty ' + d.difficulty : ''
            }}{{ d.queue ? ' · queue ' + d.queue : '' }}{{ d.exploration ? ' · exploration' : '' }}
          </dd>
          <dt>Forecasts</dt>
          <dd data-testid="ri-mdd-forecasts">
            change {{ pct(d.predictedChangeProbability) }} · resolve
            {{ pct(d.predictedResolutionProbability) }} · durable
            {{ pct(d.predictedDurabilityProbability) }} · horizon {{ d.horizonDays }} d (due
            {{ d.forecastDueAtUtc }} UTC)
          </dd>
          <dt>Budget · capacity</dt>
          <dd class="small">
            {{ d.budgetComputeSeconds ?? '—' }} s · {{ d.budgetLlmTokens ?? '—' }} tokens ·
            {{ d.budgetExposureBuckets ?? '—' }} buckets · cycle capacity
            {{ d.capacityComputeSeconds ?? '—' }} s, {{ d.capacitySlots ?? '—' }} slots,
            {{ d.remainingExposureBuckets ?? '—' }} buckets left
          </dd>
          <dt>Links</dt>
          <dd class="row">
            @if (d.investigationId) {
              <a [routerLink]="['/research-studio/intelligence/investigations', d.investigationId]"
                >Investigation #{{ d.investigationId }}</a
              >
            }
            @if (d.questionId) {
              <a [routerLink]="['/research-studio/intelligence/questions', d.questionId]"
                >Question #{{ d.questionId }}</a
              >
            }
            @if (d.comparisonId) {
              <a [routerLink]="['/research-studio/intelligence/method/comparisons', d.comparisonId]"
                >Comparison #{{ d.comparisonId }}</a
              >
            }
          </dd>
          <dt>Recorded</dt>
          <dd>
            {{ d.recordedAtUtc }} UTC · cycle {{ d.cycleKey
            }}{{ d.modelVersion ? ' · ' + d.modelVersion : '' }}
          </dd>
        </dl>
        @if (x.pendingReason) {
          <p class="small warn" role="note" data-testid="ri-mdd-pending">
            Pending: {{ x.pendingReason }}
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mdd-s-h">
        <h3 id="ri-mdd-s-h">Scores</h3>
        @if (x.scores.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Forecast scores">
            <table class="tbl" data-testid="ri-mdd-scores">
              <caption class="sr-only">
                Each forecast against its outcome and the prequential base rate
              </caption>
              <thead>
                <tr>
                  <th scope="col">Forecast</th>
                  <th scope="col">Probability → outcome</th>
                  <th scope="col">Score</th>
                  <th scope="col">Base rate</th>
                </tr>
              </thead>
              <tbody>
                @for (s of x.scores; track s.id) {
                  <tr [attr.data-testid]="'ri-mdd-score-' + s.kind">
                    <th scope="row">{{ label(s.kind) }}</th>
                    <td>
                      {{ pct(s.probability) }} →
                      {{ s.outcome === null ? 'unknown' : s.outcome ? 'yes' : 'no' }}
                    </td>
                    <td [class.warn]="s.status !== 'Scored'">{{ scoreText(s) }}</td>
                    <td class="small">
                      {{ pct(s.baseRate) }} (Brier {{ num(s.baseRateBrier) }}, n
                      {{ s.baseRateSample }}, {{ s.baseRateStratum }})
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No forecast scored yet.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mdd-f-h">
        <h3 id="ri-mdd-f-h">Follow-ups</h3>
        @if (split().observed.length) {
          <ul class="plain" data-testid="ri-mdd-followups">
            @for (f of split().observed; track f.id) {
              <li [attr.data-testid]="'ri-mdd-followup-' + f.id">
                <span class="pill" [class]="'pill tone-' + (followTone[f.kind] ?? 'muted')">{{
                  words(f.kind)
                }}</span>
                <code class="small">{{ f.evidenceRef }}</code> {{ f.reason }}
                <span class="small muted">{{ f.observedAtUtc }} UTC</span>
              </li>
            }
          </ul>
        } @else {
          <p class="small">No follow-up observed yet.</p>
        }
        @if (split().missing.length) {
          <h4>Missing</h4>
          <ul class="plain" data-testid="ri-mdd-missing">
            @for (f of split().missing; track f.id) {
              <li>
                <span class="pill tone-warn">missing</span> {{ f.reason }}
                <code class="small">{{ f.evidenceRef }}</code>
              </li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mdd-a-h">
        <h3 id="ri-mdd-a-h">Alternatives and context</h3>
        @if (alternatives().length) {
          <ol class="plain" data-testid="ri-mdd-alternatives">
            @for (a of alternatives(); track a.key) {
              <li class="small">
                <code class="clip">{{ a.value }}</code>
              </li>
            }
          </ol>
        } @else {
          <p class="small">No alternative recorded.</p>
        }
        @if (context().length) {
          <dl class="kv">
            @for (c of context(); track c.key) {
              <dt>{{ c.key }}</dt>
              <dd>
                <code class="clip">{{ c.value }}</code>
              </dd>
            }
          </dl>
        }
      </section>
    }
  `,
})
export class RiMethodDecisionPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly scoreText = scoreText;
  readonly followTone = FOLLOW_UP_TONE;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchMethodDecisionDetail>>(IDLE);
  readonly loading = signal(false);
  readonly split = computed(() => followUpSplit(this.state().data?.followUps ?? []));
  readonly alternatives = computed(() => rowsOf(this.state().data?.alternatives));
  readonly context = computed(() => rowsOf(this.state().data?.context));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('method').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  label(kind: string): string {
    return FORECAST_LABEL[kind] ?? words(kind);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such decision id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.decision(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The decision could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The decision could not be read.'));
      },
    });
  }
}
