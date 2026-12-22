import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { PiLiveBannerComponent } from '../../components/pi-live-banner/pi-live-banner.component';
import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  demotionReasons,
  otherCriteria,
  barText,
  barsOf,
  p3Progress,
  scorecardComparisons,
} from '../../model/pi-govern';
import { utc } from '../../model/pi-logic';
import { criteriaRows, signed } from '../../model/pi-observe';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type {
  PortfolioAccountAuthority,
  PortfolioAccountAuthorityEvaluation,
} from '../../types/pi-govern.types';

const PAGE = 20;

/**
 * The account's P3 authority (PI-6 §8.3, `GET accounts/{id}/authority` + `…/evaluations`): progress on the two
 * database-stamped bars (trading days of continuous Shadow, independent episodes), the scorecard comparisons against the
 * incumbent, the ceilings (platform, organisation, objective), the Govern switch, the demotion reasons and the append-only
 * evaluation history. P3 is what lets a change be APPLIED to this live account; it is never a configuration default.
 */
@Component({
  selector: 'app-pi-account-authority',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent, PiLiveBannerComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Authority (P3)</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-p3-unavailable">
        <strong>Not available yet.</strong> This engine does not serve governed application (PI-6)
        yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
    }
    @if (authority(); as a) {
      <section class="panel" aria-labelledby="pi-p3-h" data-testid="pi-p3-current">
        <h3 id="pi-p3-h">Earned now: {{ a.current.earnedLevel }}</h3>
        @if (a.current.p3Eligible) {
          <app-pi-live-banner
            tone="may"
            label="Live account: changes may be applied"
            data-testid="pi-p3-live"
          >
            P3 is earned: Portfolio Intelligence may apply a decision's change to this account's
            allocation (within the ceilings below).
          </app-pi-live-banner>
        } @else {
          <p class="small" data-testid="pi-p3-live">
            <strong>P3 not earned</strong> — nothing is applied to this account.
          </p>
        }
        @if (a.current.demoted) {
          <p class="small bad" data-testid="pi-p3-demoted"><strong>Demoted.</strong></p>
        }
        <p class="small" data-testid="pi-p3-switch">
          Govern {{ a.governEnabled ? 'ON' : 'off' }} — {{ a.governDetail }} · ceilings: platform
          {{ a.platformCeiling }}, organisation {{ a.organisationCeiling }}
        </p>
        @if (a.note) {
          <p class="small muted">{{ a.note }}</p>
        }
        @let pr = progress();
        <div class="row">
          <div class="col" data-testid="pi-p3-days">
            @if (pr.days; as d) {
              <label [attr.for]="'pi-p3-days-bar'"
                >Trading days of continuous Shadow: {{ d.value }} of {{ d.bar }}</label
              >
              <progress id="pi-p3-days-bar" [value]="d.value" [max]="d.bar">
                {{ d.value }} / {{ d.bar }}
              </progress>
              <span class="small" [class.ok]="d.met">{{ d.met ? 'met' : 'not yet' }}</span>
            } @else {
              <p class="small muted">
                Trading days of continuous Shadow: the engine reported no numeric bar.
              </p>
            }
          </div>
          <div class="col" data-testid="pi-p3-episodes">
            @if (pr.episodes; as e) {
              <label [attr.for]="'pi-p3-ep-bar'"
                >Independent episodes: {{ e.value }} of {{ e.bar }}</label
              >
              <progress id="pi-p3-ep-bar" [value]="e.value" [max]="e.bar">
                {{ e.value }} / {{ e.bar }}
              </progress>
              <span class="small" [class.ok]="e.met">{{ e.met ? 'met' : 'not yet' }}</span>
            } @else {
              <p class="small muted">Independent episodes: the engine reported no numeric bar.</p>
            }
          </div>
        </div>
        <p class="small">
          {{ a.current.scoredProposals }} proposal(s) scored prospectively · Σ realised effect
          against the incumbent {{ signed(a.current.incrementalNet) }}
        </p>
        <h4>Scorecard against the incumbent</h4>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Scorecard comparisons">
          <table class="tbl" data-testid="pi-p3-scorecard">
            <caption class="sr-only">
              Proposal against the previous policy, each with its bar
            </caption>
            <thead>
              <tr>
                <th scope="col">Comparison</th>
                <th scope="col">Measured</th>
                <th scope="col">Bar</th>
                <th scope="col">Met</th>
              </tr>
            </thead>
            <tbody>
              @for (c of comparisons(); track c.key) {
                <tr [attr.data-testid]="'pi-p3-c-' + c.key">
                  <th scope="row">{{ c.statement }}</th>
                  <td>
                    {{ c.measured
                    }}{{ (c.denominator ?? null) !== null ? ' (n = ' + c.denominator + ')' : '' }}
                  </td>
                  <td>
                    @for (b of bars(c); track b.name) {
                      <div [attr.data-testid]="'pi-p3-bar-' + c.key + '-' + b.name">
                        {{ barText(b)
                        }}{{
                          bars(c).length > 1
                            ? ' (' + b.name + ': ' + (b.met ? 'met' : 'not met') + ')'
                            : ''
                        }}
                      </div>
                    } @empty {
                      {{ c.bar }}
                    }
                  </td>
                  <td [class.bad]="!c.met">{{ c.met ? 'yes' : 'no' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (others().length) {
          <h4>Prerequisites and ceilings</h4>
          <ul class="plain">
            @for (c of others(); track c.key) {
              <li [class.bad]="!c.met">
                {{ c.met ? '✓' : '✗' }} {{ c.statement }}: {{ c.measured }} (bar {{ c.bar }})
              </li>
            }
          </ul>
        }
        <h4>Demotion</h4>
        @if (demotions().length) {
          <ul class="plain" data-testid="pi-p3-demotion">
            @for (d of demotions(); track d.key) {
              <li class="bad" [attr.data-testid]="'pi-p3-demote-' + d.key">
                Triggered — {{ d.statement }}: {{ d.measured }}
                @for (b of bars(d); track b.name) {
                  <span class="small">({{ barText(b) }})</span>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="small" data-testid="pi-p3-demotion">No demotion trigger in the window.</p>
        }
        @for (r of a.current.reasons; track $index) {
          <p class="small">{{ r }}</p>
        }
      </section>
    }

    <section class="panel" aria-labelledby="pi-p3-hist-h" data-testid="pi-p3-history">
      <h3 id="pi-p3-hist-h">Evaluations</h3>
      <app-rs-panel-state
        [state]="historyPanel()"
        (retry)="loadHistory()"
        emptyText="No P3 evaluation recorded yet."
      />
      @if (history().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="P3 evaluations">
          <table class="tbl">
            <caption class="sr-only">
              Recorded P3 evaluations, newest first · times in UTC
            </caption>
            <thead>
              <tr>
                <th scope="col">Evaluated</th>
                <th scope="col">Level</th>
                <th scope="col">Shadow days · episodes</th>
                <th scope="col">Scored · Σ effect</th>
                <th scope="col">Demotion reasons</th>
              </tr>
            </thead>
            <tbody>
              @for (e of history(); track e.id) {
                <tr [attr.data-testid]="'pi-p3-eval-' + e.id">
                  <td>{{ utc(e.evaluatedAtUtc) }}</td>
                  <td>
                    {{ e.earnedLevel }}{{ e.promoted ? ' · promoted' : ''
                    }}{{ e.demoted ? ' · demoted' : ''
                    }}{{ e.previousLevel ? ' (was ' + e.previousLevel + ')' : '' }}
                  </td>
                  <td>{{ e.shadowTradingDays }} · {{ e.independentEpisodes }}</td>
                  <td>{{ e.scoredProposals }} · {{ signed(e.incrementalNet) }}</td>
                  <td class="small">{{ demotionText(e) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() <= 1"
            (click)="go(page() - 1)"
          >
            Previous
          </button>
          <span class="small">Page {{ page() }} of {{ pages() }}</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages()"
            (click)="go(page() + 1)"
          >
            Next
          </button>
        </div>
      }
    </section>
  `,
})
export class PiAccountAuthorityPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly signed = signed;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioAccountAuthority>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly authority = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly progress = computed(() => p3Progress(this.authority()!.current));
  readonly bars = barsOf;
  readonly barText = barText;
  readonly comparisons = computed(() =>
    scorecardComparisons(this.authority()?.current.criteria ?? []),
  );
  readonly others = computed(() => otherCriteria(this.authority()?.current.criteria ?? []));
  readonly demotions = computed(() => demotionReasons(this.authority()?.current.demotion ?? []));
  readonly historyState = signal<PiState<PagedData<PortfolioAccountAuthorityEvaluation>>>(LOADING);
  readonly historyPanel = computed(() => asPanel(this.historyState()));
  readonly history = computed(() =>
    this.historyState().status === 'ready' ? (this.historyState().data?.data ?? []) : [],
  );
  readonly page = signal(1);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.historyState().data?.pager?.totalItemCount ?? 0) / PAGE)),
  );

  demotionText(e: PortfolioAccountAuthorityEvaluation): string {
    const d = demotionReasons(criteriaRows(e.demotion));
    return d.length ? d.map((x) => x.statement).join('; ') : '—';
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('p3').subscribe((t) => {
        if (t.event?.tradingAccountId == null || t.event.tradingAccountId === this.ctx.accountId())
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  go(p: number): void {
    this.page.set(p);
    this.loadHistory();
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.accountAuthority(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the account authority.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the account authority.'));
      },
    });
    this.loadHistory();
  }

  loadHistory(): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.api.accountAuthorityEvaluations(id, this.page(), PAGE).subscribe({
      next: (r) =>
        this.historyState.set(
          piEnvelope(r, 'The engine refused the evaluations.', (d) => !d?.data?.length),
        ),
      error: (e) => this.historyState.set(piFailure(e, 'Could not load the evaluations.')),
    });
  }
}
