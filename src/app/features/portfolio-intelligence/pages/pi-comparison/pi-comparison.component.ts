import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiAlternativesComponent } from '../../components/pi-alternatives/pi-alternatives.component';
import { PiP2EvidenceComponent } from '../../components/pi-p2-evidence/pi-p2-evidence.component';
import { PiAttributionComponent } from '../../components/pi-attribution/pi-attribution.component';
import { PiComparisonAuthorComponent } from '../../components/pi-comparison-author/pi-comparison-author.component';
import { PiDivergenceComponent } from '../../components/pi-divergence/pi-divergence.component';
import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  STATUS_TONE,
  VERDICT_TONE,
  decisionOf,
  nextObservationText,
  verdictText,
  freshnessOf,
  isTerminal,
  parseJson,
  unreconstructableOf,
} from '../../model/pi-compare';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

type View = 'alternatives' | 'evidence' | 'divergence' | 'attribution';
const VIEWS: { key: View; label: string }[] = [
  { key: 'alternatives', label: 'Alternatives' },
  { key: 'evidence', label: 'Frozen start & account bridge' },
  { key: 'divergence', label: 'First divergence' },
  { key: 'attribution', label: 'Attribution' },
];
export const COMPARISON_POLL_MS = 10_000;

/**
 * One comparison (PI-2, plan §3.3): the frozen start, the simulator, the cost model (labelled when it is not the
 * account's), freshness and the evidence label, the deterministic decision (Keep or Defer at P1 — nothing is applied),
 * what cannot be reconstructed, and three views: alternatives side by side, the first-divergence inspector and
 * attribution. A queued / running comparison refreshes itself (push, else every 10 s) until it ends. Until the engine
 * serves comparisons the page says so and re-probes on its own.
 */
@Component({
  selector: 'app-pi-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    PiAlternativesComponent,
    PiDivergenceComponent,
    PiAttributionComponent,
    PiP2EvidenceComponent,
    PiComparisonAuthorComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-cmp-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a comparison id.
        <a routerLink="/portfolio-intelligence">Back</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Comparison #{{ id }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      @if (state(); as s) {
        @if (s.status === 'unavailable') {
          <p class="unavailable" role="status" data-testid="pi-cmp-unavailable">
            <strong>Not available yet.</strong> {{ s.message }}
          </p>
        } @else {
          <app-rs-panel-state [state]="panel()" (retry)="load()" />
        }
      }
      @if (c(); as c) {
        <section class="panel" aria-labelledby="pi-cmp-facts">
          <h3 id="pi-cmp-facts">
            {{
              c.kind === 'WhatDidThisAdd' ? 'What did this strategy add?' : 'Explicit alternatives'
            }}
            <span
              class="pill"
              [class]="'pill tone-' + tone(c.status)"
              data-testid="pi-cmp-status"
              >{{ c.status }}</span
            >
          </h3>
          @if (decision(); as d) {
            <p
              class="notice"
              [class]="'notice notice--' + (d.disposition === 'Keep' ? 'ok' : 'warn')"
              data-testid="pi-cmp-decision"
            >
              <span>
                <strong>Decision: {{ d.disposition }}</strong
                >{{
                  d.shadowCandidate
                    ? ' · shadow candidate: ' +
                      d.shadowCandidate +
                      ' (does not establish a durable advantage)'
                    : ''
                }}
                — {{ d.summary }}
              </span>
            </p>
            @if (d.nextObservation; as n) {
              <div class="notice notice--warn" role="status" data-testid="pi-cmp-deferred-evidence">
                <span>
                  <strong>Deferred for want of evidence.</strong> No alternative has the independent
                  episodes a verdict needs. Smallest useful next observation ({{ n.alternative }}):
                  {{ n.what }}
                  <span class="small">— {{ nextText(n) }}</span>
                </span>
              </div>
            }
            @if (d.insufficientEvidence?.length) {
              <ul class="small" data-testid="pi-cmp-insufficient">
                @for (n of d.insufficientEvidence; track n.alternative) {
                  <li>
                    <span class="pill tone-warn">insufficient evidence</span>
                    <strong>{{ n.alternative }}</strong> —
                    {{ nextText(n) }}
                  </li>
                }
              </ul>
            }
            @if (d.alternatives?.length) {
              <ul class="small" data-testid="pi-cmp-verdicts">
                @for (j of d.alternatives; track j.ordinal) {
                  <li>
                    {{ j.label }}:
                    <span
                      class="pill"
                      [class]="'pill tone-' + (verdictTone[j.verdict] ?? 'muted')"
                      >{{ verdictText(j.verdict) }}</span
                    >
                  </li>
                }
              </ul>
            }
            @if (d.reasons?.length) {
              <ul class="small">
                @for (r of d.reasons; track $index) {
                  <li>{{ r }}</li>
                }
              </ul>
            }
            @if (d.claims?.length) {
              <ul class="small" data-testid="pi-cmp-claims">
                @for (cl of d.claims; track $index) {
                  <li>
                    <span class="pill" [class]="'pill tone-' + (cl.stands ? 'ok' : 'bad')">{{
                      cl.stands ? 'stands' : 'does not stand'
                    }}</span>
                    {{ cl.claim }} ({{ cl.alternative }}) — {{ cl.reason }}
                  </li>
                }
              </ul>
            }
            @if (d.withdrawnConclusions?.length) {
              <p class="notice notice--bad small" role="status">
                Withdrawn: {{ d.withdrawnConclusions!.join('; ') }}
                @if (d.firstUnavailableObservation; as v) {
                  — first observation used before it was available: {{ v.field }} of
                  <code>{{ v.opportunityId }}</code> at {{ utc(v.decisionAtUtc) }} (available
                  {{ utc(v.availableAtUtc) }}).
                }
              </p>
            }
          }
          @if (c.failureReason) {
            <p class="notice notice--bad small" role="alert" data-testid="pi-cmp-failure">
              {{ c.failureReason }}
            </p>
          }
          <app-pi-comparison-author [comparison]="c" />
          <dl class="kv" data-testid="pi-cmp-facts-list">
            <dt>Entry point</dt>
            <dd>{{ c.entryPoint }}</dd>
            <dt>Account / backtest</dt>
            <dd>
              @if (c.tradingAccountId) {
                <a
                  [routerLink]="[
                    '/portfolio-intelligence/accounts',
                    c.tradingAccountId,
                    'timeline',
                  ]"
                  >Account #{{ c.tradingAccountId }}</a
                >
              }
              @if (c.portfolioBacktestRunId) {
                <a [routerLink]="['/portfolio-backtests', c.portfolioBacktestRunId]"
                  >Portfolio backtest #{{ c.portfolioBacktestRunId }}</a
                >
              }
            </dd>
            <dt>Subject</dt>
            <dd>
              @if (c.subjectStrategyId) {
                <a [routerLink]="['/strategies', c.subjectStrategyId]"
                  >Strategy #{{ c.subjectStrategyId }}</a
                >
              } @else {
                {{ subjects() }}
              }
            </dd>
            <dt>Window (UTC)</dt>
            <dd>{{ utc(c.windowFromUtc) }} → {{ utc(c.windowToUtc) }}</dd>
            <dt>Information cut-off</dt>
            <dd>{{ utc(c.informationCutoffUtc) }} · evidence {{ c.evidenceLabel ?? '—' }}</dd>
            <dt>Frozen start</dt>
            <dd>
              <code>{{ c.startStateDigest ?? 'not frozen yet' }}</code>
            </dd>
            <dt>Cost model</dt>
            <dd data-testid="pi-cmp-cost">
              <code>{{ c.costModelKey ?? '—' }}</code>
              @if (c.costModelKey && !c.costModelIsAccounts) {
                <span class="pill tone-warn">not the account's own</span>
                <span class="small"> labelled: cannot back a P3 decision</span>
              }
            </dd>
            <dt>Simulator</dt>
            <dd>{{ c.simulator ?? '—' }}</dd>
            <dt>Objective / rules</dt>
            <dd>
              {{
                c.objectiveVersion ? 'objective v' + c.objectiveVersion : 'objective not stamped'
              }}
              · {{ c.rulesVersion ? 'rules v' + c.rulesVersion : 'no rule set' }}
            </dd>
            <dt>Trial family</dt>
            <dd>{{ c.trialFamilyKey ?? '—' }} ({{ c.trialCount }} search(es) charged)</dd>
            <dt>Queued</dt>
            <dd>
              {{ utc(c.queuedAtUtc) }} by {{ c.requestedByKind }} <code>{{ c.requestedById }}</code>
              @if (c.completedAtUtc) {
                · finished {{ utc(c.completedAtUtc)
                }}{{ c.elapsedMs !== null ? ' (' + c.elapsedMs + ' ms)' : '' }}
              }
            </dd>
          </dl>
          @if (unreconstructable().length) {
            <h4>What cannot be reconstructed</h4>
            <ul class="small" data-testid="pi-cmp-unreconstructable">
              @for (u of unreconstructable(); track $index) {
                <li>
                  @if (u.blocking) {
                    <span class="pill tone-bad">blocking</span>
                  }
                  <strong>{{ u.what }}</strong> — {{ u.why }}
                </li>
              }
            </ul>
          }
          @if (freshness(); as f) {
            <details>
              <summary>Freshness of the history used ({{ f.label ?? 'not labelled' }})</summary>
              <p class="small">{{ f.note ?? '' }}</p>
              <ul class="small">
                @for (l of f.looks ?? []; track $index) {
                  <li>
                    {{ l.symbol }} {{ l.timeframe }} · {{ l.purpose }}:
                    {{ l.allowed ? 'allowed' : 'refused' }}{{ l.reason ? ' — ' + l.reason : '' }}
                  </li>
                }
                @for (r of f.reused ?? []; track $index) {
                  <li class="muted">reused: {{ r }}</li>
                }
              </ul>
            </details>
          }
        </section>

        @if (c.alternatives.length) {
          <div class="row" role="group" aria-label="Comparison view">
            @for (v of views; track v.key) {
              <button
                type="button"
                class="btn btn-sm"
                [class.btn-primary]="view() === v.key"
                [attr.aria-pressed]="view() === v.key"
                (click)="pick(v.key)"
                [attr.data-testid]="'pi-cmp-view-' + v.key"
              >
                {{ v.label }}
              </button>
            }
          </div>
          @switch (view()) {
            @case ('alternatives') {
              <app-pi-alternatives [comparison]="c" [currency]="currency()" />
            }
            @case ('divergence') {
              <app-pi-divergence
                [comparisonId]="c.id"
                [alternatives]="c.alternatives"
                [currency]="currency()"
              />
            }
            @case ('attribution') {
              <app-pi-attribution [comparisonId]="c.id" [currency]="currency()" />
            }
            @case ('evidence') {
              <app-pi-p2-evidence [comparison]="c" [currency]="currency()" />
            }
          }
        } @else if (!terminal()) {
          <p class="muted" role="status" data-testid="pi-cmp-running">
            The comparison is {{ c.status.toLowerCase() }} on the research role; this page updates
            when it ends.
          </p>
        }
      }
    }
  `,
})
export class PiComparisonPageComponent implements OnInit {
  private readonly api = inject(PiCompareApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly views = VIEWS;
  readonly nextText = nextObservationText;
  readonly verdictTone = VERDICT_TONE;
  readonly verdictText = verdictText;
  readonly utc = utc;
  raw = '';
  id: number | null = null;

  readonly state = signal<PiState<PortfolioComparisonDto> | null>(null);
  readonly loading = signal(false);
  readonly view = signal<View>('alternatives');
  readonly panel = computed(() => {
    const s = this.state();
    return s ? asPanel(s) : LOADING;
  });
  readonly c = computed(() => {
    const s = this.state();
    return s && s.status === 'ready' ? s.data : null;
  });
  readonly terminal = computed(() => isTerminal(this.c()?.status ?? 'Queued'));
  readonly decision = computed(() => (this.c() ? decisionOf(this.c()!) : null));
  readonly unreconstructable = computed(() => (this.c() ? unreconstructableOf(this.c()!) : []));
  readonly freshness = computed(() => (this.c() ? freshnessOf(this.c()!) : null));
  readonly currency = computed(
    () => parseJson<{ currency?: string }>(this.c()?.startStateJson)?.currency ?? null,
  );
  readonly subjects = computed(() => {
    const req = parseJson<{ subjectStrategyIds?: number[] }>(this.c()?.requestJson);
    const ids = req?.subjectStrategyIds ?? [];
    return ids.length ? ids.map((s) => `Strategy #${s}`).join(', ') : '—';
  });

  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    const v = this.route.snapshot.queryParamMap.get('view');
    if (v === 'divergence' || v === 'attribution' || v === 'alternatives') this.view.set(v);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe((t) => {
        if (t.event && t.event.subjectId !== this.id) return;
        if (t.cause === 'poll' && this.terminal() && this.state()?.status !== 'unavailable') return;
        this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state()?.status !== 'ready') this.state.set(LOADING);
    this.api.get(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the comparison.'));
        this.schedule();
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the comparison.'));
        this.schedule();
      },
    });
  }

  pick(v: View): void {
    this.view.set(v);
    void this.router.navigate([], {
      queryParams: { view: v },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  tone(status: string): string {
    return STATUS_TONE[status] ?? 'muted';
  }

  /** While queued / running (or not served yet) the page refreshes itself; never while the tab is hidden. */
  private schedule(): void {
    this.clearTimer();
    const s = this.state();
    const waiting =
      s?.status === 'unavailable'
        ? 60_000
        : this.c() && !this.terminal()
          ? COMPARISON_POLL_MS
          : null;
    if (
      waiting === null ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    )
      return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load(true);
    }, waiting);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
