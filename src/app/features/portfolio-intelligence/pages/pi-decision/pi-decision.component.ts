import { PiProposalRefusalsComponent } from '../../components/pi-proposal-refusals/pi-proposal-refusals.component';
import { PiLiveBannerComponent } from '../../components/pi-live-banner/pi-live-banner.component';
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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import {
  asPanel,
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  WITHHELD,
  linkStateOf,
} from '../../model/pi-availability';
import {
  isVersionConflict,
  positiveId,
  typedBlocked,
  typedWordProblems,
  utc,
} from '../../model/pi-logic';
import {
  DECISION_STATUS_TONE,
  DISPOSITION_TEXT,
  HALT_WORD,
  OUTCOME_TEXT,
  OUTCOME_TONE,
  actualAccount,
  amount,
  assumptionRows,
  decisionCurrency,
  docRows,
  doingNothingText,
  hypotheticalPaths,
  isTerminal,
  optionRows,
  pct,
  predictionRows,
  scoreRows,
  shadowNotes,
} from '../../model/pi-observe';
import { fillCountsText, fillLabel } from '../../model/pi-compare';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import type { PortfolioDecision, PortfolioDecisionFollowUp } from '../../types/pi-observe.types';

/**
 * One PI-5 decision (FR-P18 – FR-P20): the FROZEN account state at the decision instant, every alternative with the
 * constraint that ruled it out, the registered prediction, the disposition, each follow-up with the live account's ACTUAL
 * result apart from the HYPOTHETICAL shadow paths, and — at the horizon — the score: retrieval, numbers, interpretation and
 * action scored separately, and "would doing nothing have been better". Fills carry fork B's Recorded / Hypothetical labels:
 * the account's are recorded, every shadow path's hypothetical. `portfolio.manage` may halt it (typed HALT): its shadow and
 * score stop, a queued application of it is revoked and an APPLIED one's revert is queued (feat/ri 2da30212e); it stays in
 * every denominator.
 */
@Component({
  selector: 'app-pi-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PiLiveBannerComponent,
    RouterLink,
    PiProposalRefusalsComponent,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Decision #{{ raw }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a routerLink="/portfolio-intelligence/decisions">All decisions</a></p>
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="pi-d-notice"
      >
        <span>{{ n.text }}</span>
      </p>
    }
    @if (id === null) {
      <p role="alert" data-testid="pi-d-bad-id">No such decision id.</p>
    } @else if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-d-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        decisions (PI-5) yet.
      </p>
    } @else {
      <app-rs-panel-state
        [state]="panel()"
        (retry)="load()"
        emptyText="The engine returned nothing for this decision."
      />
    }
    @if (decision(); as d) {
      <section class="panel" aria-labelledby="pi-d-h" data-testid="pi-d-summary">
        <h3 id="pi-d-h">
          {{ dispositionText[d.disposition] ?? d.disposition }}
          <span
            class="pill"
            [class]="'pill tone-' + (statusTone[d.status] ?? 'muted')"
            data-testid="pi-d-status"
            >{{ d.status }}</span
          >
        </h3>
        <p data-testid="pi-d-disposition">{{ d.dispositionReason }}</p>
        @if (d.appliedAtUtc) {
          <app-pi-live-banner
            label="Live account: this decision was applied"
            data-testid="pi-d-applied"
          >
            Its change was applied to the account's allocation at {{ utc(d.appliedAtUtc) }} (PI-6).
            Halting it queues the revert of that change.
          </app-pi-live-banner>
        } @else {
          <p class="small muted" data-testid="pi-d-observe-only">
            Observe only: nothing of this decision was applied to the account.
          </p>
        }
        <dl class="kv">
          <dt>Account</dt>
          <dd>
            <a [routerLink]="['/portfolio-intelligence/accounts', d.tradingAccountId]"
              >#{{ d.tradingAccountId }}</a
            >
          </dd>
          <dt>Evidence</dt>
          <dd class="row">
            <a [routerLink]="['/portfolio-intelligence/comparisons', d.comparisonId]"
              >comparison #{{ d.comparisonId }}</a
            >
            @switch (link(d.proposalId, d.proposalLink)) {
              @case ('linked') {
                <a [routerLink]="['/portfolio-intelligence/proposals', d.proposalId]"
                  >proposal #{{ d.proposalId }}</a
                >
              }
              @case ('withheld') {
                <span class="small muted" data-testid="pi-d-proposal-hidden"
                  >proposal: {{ withheld }}</span
                >
              }
              @case ('none') {
                <span class="small muted" data-testid="pi-d-proposal-none">proposal: none</span>
              }
              @default {
                <span class="small muted" data-testid="pi-d-proposal-hidden"
                  >proposal: {{ hidden }}</span
                >
              }
            }
            @switch (link(d.commissionId, d.commissionLink)) {
              @case ('linked') {
                <a [routerLink]="['/portfolio-intelligence/commissions', d.commissionId]"
                  >commission #{{ d.commissionId }}</a
                >
              }
              @case ('withheld') {
                <span class="small muted" data-testid="pi-d-commission-hidden"
                  >commission: {{ withheld }}</span
                >
              }
              @case ('none') {
                <span class="small muted" data-testid="pi-d-commission-none">commission: none</span>
              }
              @default {
                <span class="small muted" data-testid="pi-d-commission-hidden"
                  >commission: {{ hidden }}</span
                >
              }
            }
          </dd>
          <dt>Authority at decision</dt>
          <dd>
            {{ d.levelAtDecision
            }}{{ d.proposedChange ? ' · a change was proposed' : ' · no change proposed' }}
          </dd>
          <dt>Objective</dt>
          <dd>
            v{{ d.objectiveVersion ?? '—' }} — {{ d.objectivePurpose || '—' }} · minimum worthwhile
            change {{ d.minimumWorthwhileChange }}
          </dd>
          <dt>Horizon</dt>
          <dd>
            {{ d.horizonTradingDays }} trading days ({{ d.horizonClock }}) · shadow from
            {{ utc(d.shadowFromUtc) }} → {{ utc(d.horizonEndUtc) }}
          </dd>
          <dt>Market environment</dt>
          <dd>{{ d.environmentKey || '—' }}</dd>
          <dt>Recorded</dt>
          <dd>
            {{ utc(d.recordedAtUtc) }} (stamped by the database) ·
            {{ d.followUpCount }} follow-up(s)
          </dd>
          @if (d.quantityViolations > 0) {
            <dt>Quantity violations</dt>
            <dd class="bad">
              {{ d.quantityViolations }} number(s) did not re-derive from the stored comparison —
              withholds P2.
            </dd>
          }
          @if (d.expiredAtUtc) {
            <dt>Expired</dt>
            <dd>{{ utc(d.expiredAtUtc) }} — {{ d.expiryReason }}</dd>
          }
          @if (d.statusReason) {
            <dt>Status</dt>
            <dd>{{ d.statusReason }}</dd>
          }
        </dl>
        @if (canManage && !terminal()) {
          <button
            type="button"
            class="btn btn-sm btn-destructive"
            (click)="openHalt()"
            data-testid="pi-d-halt"
          >
            Halt this decision…
          </button>
        }
      </section>

      <section class="panel" aria-labelledby="pi-d-state-h" data-testid="pi-d-state">
        <h3 id="pi-d-state-h">Frozen state at the decision instant</h3>
        <p class="small muted">
          Digest <code>{{ d.stateDigest }}</code> — every shadow path replays from this start.
        </p>
        <dl class="kv">
          @for (r of stateRows(); track r.key) {
            <dt>{{ r.key }}</dt>
            <dd class="clip">{{ r.value }}</dd>
          }
        </dl>
        @if (contextRows().length) {
          <details>
            <summary>
              Context (currency, clock, positions, external positions, pending orders, margin,
              coverage)
            </summary>
            <dl class="kv">
              @for (r of contextRows(); track r.key) {
                <dt>{{ r.key }}</dt>
                <dd class="clip">{{ r.value }}</dd>
              }
            </dl>
          </details>
        }
        @if (evidenceRows().length) {
          <details>
            <summary>Evidence identity</summary>
            <dl class="kv">
              @for (r of evidenceRows(); track r.key) {
                <dt>{{ r.key }}</dt>
                <dd class="clip">{{ r.value }}</dd>
              }
            </dl>
          </details>
        }
      </section>

      <section class="panel" aria-labelledby="pi-d-alt-h">
        <h3 id="pi-d-alt-h">Alternatives</h3>
        @if (options().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Alternatives">
            <table class="tbl" data-testid="pi-d-options">
              <caption class="sr-only">
                Every alternative, the constraint that ruled it out and its registered prediction
              </caption>
              <thead>
                <tr>
                  <th scope="col">Alternative</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Ruled out by</th>
                  <th scope="col">Expected effect [90 %]</th>
                  <th scope="col">P(benefit)</th>
                  <th scope="col">Mechanism · shadow</th>
                </tr>
              </thead>
              <tbody>
                @for (o of options(); track o.option.id) {
                  <tr [attr.data-testid]="'pi-d-option-' + o.option.ordinal">
                    <th scope="row">
                      {{ o.option.label }}
                      <div class="small muted">
                        {{ o.role }}{{ o.option.isChosen ? ' · chosen' : ''
                        }}{{ o.option.isLive ? ' · live' : '' }}
                      </div>
                    </th>
                    <td>{{ o.option.verdict }}</td>
                    <td class="small">{{ o.ruledOut ?? '—' }}</td>
                    <td>{{ o.interval }}</td>
                    <td>{{ pct(o.option.probabilityBeneficial, 0) }}</td>
                    <td class="small">
                      {{ o.option.expectedMechanism ?? '—' }}{{ o.shadow ? ' · ' + o.shadow : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No alternative recorded.</p>
        }
        @if (prediction().length) {
          <h4>Prediction</h4>
          <dl class="kv" data-testid="pi-d-prediction">
            @for (r of prediction(); track r.key) {
              <dt>{{ r.key }}</dt>
              <dd class="clip">{{ r.value }}</dd>
            }
          </dl>
        }
        @if (reversalRows().length) {
          <h4>Reversal condition</h4>
          <dl class="kv">
            @for (r of reversalRows(); track r.key) {
              <dt>{{ r.key }}</dt>
              <dd class="clip">{{ r.value }}</dd>
            }
          </dl>
        }
      </section>

      <section class="panel" aria-labelledby="pi-d-fu-h" data-testid="pi-d-followups">
        <h3 id="pi-d-fu-h">Follow-ups</h3>
        @if (followUps().status === 'loading') {
          <p class="small muted" role="status">Loading follow-ups…</p>
        } @else if (followUps().status !== 'ready') {
          <p class="small bad" role="alert">{{ followUps().message }}</p>
        }
        @for (f of followUps().data ?? []; track f.id) {
          <article
            class="panel"
            [attr.data-testid]="'pi-d-fu-' + f.sequence"
            [attr.aria-label]="'Follow-up ' + f.sequence"
          >
            <h4>
              #{{ f.sequence }} {{ f.kind }} · {{ f.status }}
              <span class="small muted"
                >{{ utc(f.atUtc) }} · window {{ utc(f.windowFromUtc) }} →
                {{ utc(f.windowToUtc) }}</span
              >
            </h4>
            @if (f.statusReason) {
              <p class="small">{{ f.statusReason }}</p>
            }
            <div class="row">
              <div class="col panel" [attr.data-testid]="'pi-d-fu-actual-' + f.sequence">
                <h5>Actual — the live account</h5>
                @let a = actual(f);
                <p>
                  Net {{ signed(a.net) }} · costs {{ signed(a.costs) }} ·
                  {{ a.fills ?? '—' }} closed fill(s)
                </p>
                <!-- The live account's closed fills ARE the record: recorded, never hypothetical. -->
                <p class="small" [attr.data-testid]="'pi-d-fu-actual-fills-' + f.sequence">
                  Fill origin: {{ actualFills(a.fills) ?? 'fill count not recorded' }}
                </p>
                <p class="small">
                  Replay of the live policy against them: residual {{ signed(f.replayResidual) }} —
                  {{
                    f.replayWithinTolerance === null
                      ? d.appliedAtUtc
                        ? 'not judged after an application (the account no longer runs the frozen policy)'
                        : 'not judged'
                      : f.replayWithinTolerance
                        ? 'within tolerance'
                        : 'OUTSIDE tolerance'
                  }}
                </p>
              </div>
              <div class="col panel" [attr.data-testid]="'pi-d-fu-hypothetical-' + f.sequence">
                <h5>Hypothetical — shadow paths (replayed, never filled)</h5>
                @if (paths(f).length) {
                  <div
                    class="tbl-wrap"
                    tabindex="0"
                    role="region"
                    [attr.aria-label]="'Hypothetical paths of follow-up ' + f.sequence"
                  >
                    <table class="tbl">
                      <caption class="sr-only">
                        Every shadowed path from the frozen start, hypothetical
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Path</th>
                          <th scope="col">Net</th>
                          <th scope="col">vs previous</th>
                          <th scope="col">Max DD</th>
                          <th scope="col">Fills (taken / refused)</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (p of paths(f); track p.ordinal) {
                          <tr>
                            <th scope="row">
                              {{ p.label }} <span class="small muted">{{ p.role }}</span>
                            </th>
                            <td>{{ signed(p.net) }}</td>
                            <td>
                              {{ signed(p.netEffect)
                              }}{{ p.firstDivergence ? ' · first: ' + p.firstDivergence : '' }}
                            </td>
                            <td>
                              {{
                                p.maxDrawdownPct !== null ? p.maxDrawdownPct.toFixed(2) + ' %' : '—'
                              }}
                            </td>
                            <td
                              [attr.data-testid]="
                                'pi-d-fu-path-fills-' + f.sequence + '-' + p.ordinal
                              "
                            >
                              {{ pathFills(p) }}
                              <span class="pill tone-warn">replayed path</span>
                              · refused {{ p.refused ?? '—' }}
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="small muted">No shadow path in this follow-up.</p>
                }
                @for (n of notes(f); track $index) {
                  <p class="small muted">{{ n }}</p>
                }
              </div>
            </div>
            @if (f.divergenceReason) {
              <p class="small">First divergence: {{ f.divergenceReason }}</p>
            }
            @if (assumptions(f).length) {
              <div
                class="tbl-wrap"
                tabindex="0"
                role="region"
                [attr.aria-label]="'Assumptions at follow-up ' + f.sequence"
              >
                <table class="tbl" [attr.data-testid]="'pi-d-fu-assumptions-' + f.sequence">
                  <caption class="sr-only">
                    Assumptions: whether each holds, when the data broke it and when a follow-up saw
                    it
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Assumption</th>
                      <th scope="col">Holds</th>
                      <th scope="col">Broken</th>
                      <th scope="col">Detected</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of assumptions(f); track x.key) {
                      <tr>
                        <th scope="row">
                          <code>{{ x.key }}</code> <span class="small muted">{{ x.evidence }}</span>
                        </th>
                        <td [class.bad]="!x.holds">{{ x.holds ? 'yes' : 'no' }}</td>
                        <td>{{ utc(x.brokenAtUtc) }}</td>
                        <td>{{ utc(x.detectedAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </article>
        } @empty {
          @if (followUps().status === 'ready') {
            <p class="small">No follow-up yet.</p>
          }
        }
      </section>

      <section class="panel" aria-labelledby="pi-d-score-h" data-testid="pi-d-score">
        <h3 id="pi-d-score-h">Score at the horizon</h3>
        @if (d.score; as s) {
          <p>
            <span
              class="pill"
              [class]="'pill tone-' + (outcomeTone[s.outcome] ?? 'muted')"
              data-testid="pi-d-outcome"
              >{{ outcomeText[s.outcome] ?? s.outcome }}</span
            >
            {{ s.prospective ? 'prospective' : 'NOT prospective — shown, never counted' }} · scored
            {{ utc(s.scoredAtUtc) }}
          </p>
          <p>
            Realised {{ signed(s.netEffect) }} against expected {{ signed(s.expectedEffect) }} [{{
              signed(s.predictedLow)
            }}, {{ signed(s.predictedHigh) }}] — interval
            {{ s.intervalHit === null ? 'not judged' : s.intervalHit ? 'hit' : 'missed'
            }}{{ s.brierComponent !== null ? ' · Brier ' + s.brierComponent.toFixed(3) : '' }}
          </p>
          <dl class="kv" data-testid="pi-d-scores">
            @for (r of scores(); track r.key) {
              <dt>{{ r.label }}</dt>
              <dd [attr.data-testid]="'pi-d-score-' + r.key">{{ r.value.toFixed(2) }}</dd>
            }
          </dl>
          <p data-testid="pi-d-nothing">
            <strong>Would doing nothing have been better?</strong> {{ nothing() }}
          </p>
          @if (explanation().length) {
            <h4>Explanation (from stored numbers)</h4>
            <dl class="kv">
              @for (r of explanation(); track r.key) {
                <dt>{{ r.key }}</dt>
                <dd class="clip">{{ r.value }}</dd>
              }
            </dl>
          }
        } @else {
          <p class="small">
            Not scored yet: a score is refused before the decision's horizon ({{
              utc(d.horizonEndUtc)
            }}).
          </p>
        }
      </section>
      <app-pi-proposal-refusals [decisionId]="d.id" />
    }

    <app-rs-reason-dialog
      [open]="halting()"
      title="Halt this decision?"
      [message]="haltMessage()"
      confirmLabel="Halt"
      tone="danger"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="halt($event)"
      (cancelled)="halting.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiDecisionPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one. */
  readonly hidden = HIDDEN_OR_MISSING;
  readonly withheld = WITHHELD;
  readonly link = linkStateOf;
  private readonly api = inject(PiObserveApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly word = HALT_WORD;
  readonly utc = utc;
  readonly pct = pct;
  /** Every amount on this page is in the account's currency. */
  signed(v: number | null | undefined): string {
    return amount(v, this.currency());
  }
  readonly dispositionText = DISPOSITION_TEXT;
  readonly statusTone = DECISION_STATUS_TONE;
  readonly outcomeText = OUTCOME_TEXT;
  readonly outcomeTone = OUTCOME_TONE;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioDecision>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly decision = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  /** The account currency of the frozen state (null when the detail does not carry it: amounts unlabelled). */
  readonly currency = computed(() => decisionCurrency(this.decision()));
  readonly followUps = signal<PiState<PortfolioDecisionFollowUp[]>>(LOADING);
  readonly halting = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly terminal = computed(() => isTerminal(String(this.decision()?.status ?? '')));
  readonly options = computed(() => optionRows(this.decision()?.options, this.currency()));
  readonly prediction = computed(() => (this.decision() ? predictionRows(this.decision()!) : []));
  readonly stateRows = computed(() => docRows(this.decision()?.state));
  readonly contextRows = computed(() => docRows(this.decision()?.stateContext));
  readonly evidenceRows = computed(() => docRows(this.decision()?.evidenceIdentity));
  readonly reversalRows = computed(() => docRows(this.decision()?.reversalCondition));
  readonly scores = computed(() =>
    this.decision()?.score ? scoreRows(this.decision()!.score!) : [],
  );
  readonly nothing = computed(() =>
    this.decision()?.score ? doingNothingText(this.decision()!.score!, this.currency()) : '',
  );
  readonly explanation = computed(() => docRows(this.decision()?.score?.explanation));
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), HALT_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), HALT_WORD));

  readonly recordedLabel = fillLabel('Recorded');
  readonly hypotheticalLabel = fillLabel('Hypothetical');
  /** The live account's closed fills are RECORDED fills (the record itself). */
  actualFills(n: number | null): string | null {
    return n === null ? null : fillCountsText(n, 0);
  }
  /**
   * A shadow path's fills as the ENGINE counted them (recorded at this size vs only this replay); "not recorded" on a follow-up
   * computed before the counts were stored — never derived from `taken`.
   */
  pathFills(p: { recordedFillCount: number | null; hypotheticalFillCount: number | null }): string {
    return p.recordedFillCount === null || p.hypotheticalFillCount === null
      ? 'fill origin not recorded'
      : (fillCountsText(p.recordedFillCount, p.hypotheticalFillCount) ??
          'fill origin not recorded');
  }
  readonly haltMessage = computed(() =>
    this.decision()?.appliedAtUtc
      ? 'Affects a LIVE account: its shadow and score stop, and because this decision was applied, its revert is queued through the allocation service (safe reversion; open positions keep their exits and stops). It stays in every scorecard denominator.'
      : 'Its shadow and its score stop, and a queued application of it is revoked (a halt always wins). It stays in every scorecard denominator as unresolved, so halting can never improve a score.',
  );
  readonly actual = actualAccount;
  readonly paths = hypotheticalPaths;
  readonly notes = shadowNotes;
  assumptions(f: PortfolioDecisionFollowUp) {
    return assumptionRows(f.assumptions);
  }

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('decisions').subscribe((t) => {
        if (t.event?.subjectId == null || t.event.subjectId === this.id) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.decision(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the decision.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the decision.'));
      },
    });
    this.api.followUps(this.id, true).subscribe({
      next: (r) =>
        this.followUps.set(piEnvelope(r, 'The engine refused the follow-ups.', () => false)),
      error: (e) => this.followUps.set(piFailure(e, 'Could not load the follow-ups.')),
    });
  }

  openHalt(): void {
    this.typed.set('');
    this.error.set(null);
    this.halting.set(true);
  }

  halt(reason: string): void {
    const d = this.decision();
    if (!d || this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.halt(d.id, { reason, expectedVersion: d.version }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.halting.set(false);
          this.notice.set({ tone: 'ok', text: r.message || 'Decision halted.' });
          this.load(true);
        } else if (isVersionConflict(r?.responseCode)) {
          this.halting.set(false);
          this.notice.set({
            tone: 'warn',
            text: `${r?.message ?? 'The decision changed.'} It was reloaded — nothing was halted.`,
          });
          this.load();
        } else if (r?.responseCode === '-202-approval') {
          this.halting.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused to halt the decision.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused to halt the decision.').message);
      },
    });
  }
}
