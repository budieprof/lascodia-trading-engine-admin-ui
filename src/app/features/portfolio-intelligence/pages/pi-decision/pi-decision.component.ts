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
import {
  RK_TONES,
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  num,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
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
  docFacts,
  doingNothingText,
  headlineOption,
  horizonElapsed,
  hypotheticalPaths,
  isTerminal,
  kitTone,
  optionRows,
  pct,
  scoreRows,
  shadowNotes,
  type DocFacts,
} from '../../model/pi-observe';
import { fillCountsText, fillLabel } from '../../model/pi-compare';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import type { PortfolioDecision, PortfolioDecisionFollowUp } from '../../types/pi-observe.types';

/** Frozen-state keys that are amounts in the account's currency (the unit is added; the value is the engine's). */
const MONEY_KEY = /(equity|balance|margin|net|cost|risk|pnl|exposure)$/i;

/**
 * One PI-5 decision (FR-P18 – FR-P20): the FROZEN account state at the decision instant, every alternative with the
 * constraint that ruled it out, the registered prediction, the disposition, each follow-up with the live account's ACTUAL
 * result apart from the HYPOTHETICAL shadow paths, and — at the horizon — the score: retrieval, numbers, interpretation and
 * action scored separately, and "would doing nothing have been better". Fills carry fork B's Recorded / Hypothetical labels:
 * the account's are recorded, every shadow path's hypothetical. `portfolio.manage` may halt it (typed HALT): its shadow and
 * score stop, a queued application of it is revoked and an APPLIED one's revert is queued (feat/ri 2da30212e); it stays in
 * every denominator. Research kit v2: page shell (answer first: disposition, live state, the prediction in the KPI strip),
 * engine documents as typed fact grids with a raw expander, related records in the rail.
 */
@Component({
  selector: 'app-pi-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PiLiveBannerComponent,
    RouterLink,
    PiProposalRefusalsComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .lede-p {
        margin: 4px 0 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text-secondary);
        max-width: 80ch;
      }
      tr.chosen > * {
        background: color-mix(in srgb, var(--accent) 7%, transparent);
      }
      .fu {
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        background: var(--rk-surface);
      }
      .fu + .fu {
        margin-top: 8px;
      }
      .fu > summary {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        align-items: center;
        padding: 8px 12px;
        cursor: pointer;
        font-size: 12.5px;
      }
      .fu > summary strong {
        font-size: 13px;
      }
      .fu__body {
        padding: 4px 12px 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-width: 0;
      }
      .side {
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        padding: 8px 10px;
        min-width: 0;
      }
      .side--actual {
        border-left: 3px solid var(--rk-tone-ok);
      }
      .side--hyp {
        border-left: 3px dashed var(--rk-tone-warn);
      }
      .side h4 {
        margin: 0 0 6px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .side p {
        margin: 4px 0;
        font-size: 12.5px;
      }
      .scores {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 8px;
      }
      .scores li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 2px 10px;
        font-size: 12.5px;
      }
      .scores li .pi-bar {
        grid-column: 1 / -1;
      }
      .scores strong {
        font-variant-numeric: tabular-nums;
      }
      .raw summary {
        font-size: 12px;
        color: var(--text-secondary);
        cursor: pointer;
        margin-top: 8px;
      }
      .raw pre {
        margin: 6px 0 0;
        padding: 8px;
        max-height: 260px;
        overflow: auto;
        font-family: var(--font-mono);
        font-size: 11.5px;
        background: var(--rk-surface-sunken);
        border-radius: 6px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .sub-k {
        margin: 12px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .links {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .links li {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
        font-size: 13px;
        min-width: 0;
      }
      .links li:first-child {
        border-top: 0;
      }
      .links .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .hints {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .hint {
        display: grid;
        grid-template-columns: 18px minmax(0, 1fr);
        gap: 6px;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .hint__g {
        font-size: 9px;
        line-height: 18px;
        text-align: center;
      }
      .hint.t-ok .hint__g {
        color: var(--rk-tone-ok);
      }
      .hint.t-warn .hint__g {
        color: var(--rk-tone-warn);
      }
      .hint.t-bad .hint__g {
        color: var(--rk-tone-bad);
      }
      .hint.t-info .hint__g {
        color: var(--rk-tone-info);
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div data-testid="pi-d-bad-id">
        <rk-state
          status="notFound"
          title="Hidden from you or does not exist"
          [message]="'“' + raw + '” is not a decision id.'"
        >
          <a routerLink="/portfolio-intelligence/decisions">All decisions</a>
        </rk-state>
      </div>
    } @else {
      <rk-page-shell
        [title]="title()"
        [eyebrow]="eyebrow()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="The decision at a glance"
        [asOf]="readAt()"
        [source]="decision() ? 'engine decision v' + decision()!.version : null"
        [rail]="!!decision()"
        railLabel="Related records and provenance"
        testId="pi-d-summary"
      >
        <ng-container rkStatus>
          @if (decision(); as d) {
            <span data-testid="pi-d-status"><rk-chip [state]="statusState(d.status)" /></span>
            @if (d.appliedAtUtc) {
              <span class="live-chip" data-testid="pi-d-live-chip">Live account: applied</span>
            }
          }
        </ng-container>
        <ng-container rkLede>
          @if (decision(); as d) {
            <p class="lede-p" data-testid="pi-d-disposition">{{ d.dispositionReason }}</p>
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/decisions">All decisions</a>
          @if (decision() && canManage && !terminal()) {
            <button
              type="button"
              class="btn btn-sm btn-destructive"
              (click)="openHalt()"
              data-testid="pi-d-halt"
            >
              Halt this decision…
            </button>
          }
        </ng-container>

        <ng-container rkNotice>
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
          @if (decision(); as d) {
            @if (d.appliedAtUtc) {
              <app-pi-live-banner
                label="Live account: this decision was applied"
                data-testid="pi-d-applied"
              >
                Its change was applied to the account's allocation at {{ utc(d.appliedAtUtc) }}
                (PI-6). Halting it queues the revert of that change.
                <a [routerLink]="allocationRoute(d.tradingAccountId)">Open the allocation</a>
              </app-pi-live-banner>
            } @else {
              <p class="small muted" data-testid="pi-d-observe-only">
                Observe only: nothing of this decision was applied to the account.
              </p>
            }
            @if (d.quantityViolations > 0) {
              <p class="notice notice--bad" role="note" data-testid="pi-d-violations">
                <span
                  ><strong>{{ d.quantityViolations }} quantity violation(s):</strong> number(s) that
                  did not re-derive from the stored comparison — this withholds P2.</span
                >
              </p>
            }
          }
        </ng-container>

        <app-pi-state
          [state]="state()"
          shape="facts"
          unavailableTestId="pi-d-unavailable"
          emptyText="The engine returned nothing for this decision."
          loadingLabel="Loading the decision…"
          (retry)="load()"
        >
          <a routerLink="/portfolio-intelligence/decisions">All decisions</a>
        </app-pi-state>

        @if (decision(); as d) {
          <div class="pi-stack">
            <rk-section
              title="Alternatives considered"
              [count]="options().length"
              countNoun="alternatives"
              [hint]="
                'Every alternative in the engine’s order, the constraint that ruled it out and its registered prediction' +
                (currency() ? ' · amounts in ' + currency() : '') +
                '. The chosen one is highlighted.'
              "
              [flush]="options().length > 0"
            >
              @if (options().length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Alternatives table"
                >
                  <table class="rk-table" data-testid="pi-d-options">
                    <caption class="sr-only">
                      Every alternative, the constraint that ruled it out and its registered
                      prediction
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Alternative</th>
                        <th scope="col">Verdict</th>
                        <th scope="col">Ruled out by</th>
                        <th scope="col" class="num">
                          Expected effect [90 %]{{ currency() ? ' (' + currency() + ')' : '' }}
                        </th>
                        <th scope="col" class="num">P(benefit)</th>
                        <th scope="col">Mechanism</th>
                        <th scope="col">Shadow</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (o of options(); track o.option.id) {
                        <tr
                          [attr.data-testid]="'pi-d-option-' + o.option.ordinal"
                          [class.chosen]="o.option.isChosen"
                        >
                          <th scope="row">
                            {{ o.option.label }}
                            <div class="small muted">
                              {{ o.role }}
                              @if (o.option.isChosen) {
                                <rk-chip tone="accent" label="chosen" size="sm" />
                              }
                              @if (o.option.isLive) {
                                <rk-chip tone="neutral" label="live policy" size="sm" />
                              }
                            </div>
                            @if (o.option.comparisonAlternativeId) {
                              <a
                                class="small"
                                [routerLink]="comparisonRoute(d.comparisonId)"
                                [queryParams]="{ view: 'alternatives' }"
                                >alternative #{{ o.option.comparisonAlternativeId }}</a
                              >
                            }
                          </th>
                          <td>{{ o.option.verdict }}</td>
                          <td class="small">
                            @if (o.ruledOut) {
                              <code>{{ o.ruledOut }}</code>
                            } @else {
                              —
                            }
                          </td>
                          <td class="num">{{ o.interval }}</td>
                          <td class="num">{{ pct(o.option.probabilityBeneficial, 0) }}</td>
                          <td class="small">{{ o.option.expectedMechanism ?? '—' }}</td>
                          <td class="small">{{ o.shadow ?? 'not in the shadow sample' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <rk-state status="empty" [compact]="true" title="No alternative recorded." />
              }
            </rk-section>

            <div class="pi-pair">
              <rk-section
                title="Registered prediction"
                hint="Recorded before the outcome was known — the score reads it, never a later one."
              >
                <div data-testid="pi-d-prediction">
                  @if (predictionFacts().facts.length) {
                    <rk-fact-grid [facts]="factsOf(predictionFacts())" [columns]="2" />
                  } @else {
                    <p class="small muted">No prediction fact beyond the alternatives.</p>
                  }
                  @if (predictionFacts().raw; as r) {
                    <details class="raw">
                      <summary>
                        Raw engine record{{
                          predictionFacts().nested.length
                            ? ' — also ' + predictionFacts().nested.join(', ')
                            : ''
                        }}
                      </summary>
                      <pre>{{ r }}</pre>
                    </details>
                  }
                </div>
              </rk-section>
              <rk-section
                title="Reversal condition"
                hint="When the decision would be undone — the engine's own condition."
              >
                <div data-testid="pi-d-reversal">
                  @if (reversalFacts().facts.length) {
                    <rk-fact-grid [facts]="factsOf(reversalFacts())" [columns]="1" />
                  } @else {
                    <p class="small muted">No reversal condition recorded.</p>
                  }
                  @if (reversalFacts().raw; as r) {
                    <details class="raw">
                      <summary>Raw engine record</summary>
                      <pre>{{ r }}</pre>
                    </details>
                  }
                </div>
              </rk-section>
            </div>

            <rk-section
              title="Follow-ups"
              [count]="followUps().data?.length ?? null"
              countNoun="follow-ups"
              hint="Each follow-up keeps the live account's ACTUAL (recorded) result apart from the HYPOTHETICAL shadow paths replayed from the frozen start. The newest is open."
              testId="pi-d-followups"
            >
              @if (followUps().status === 'loading') {
                <p class="small muted" role="status">Loading follow-ups…</p>
              } @else if (followUps().status !== 'ready') {
                <p class="small bad" role="alert">{{ followUps().message }}</p>
              }
              @for (f of followUps().data ?? []; track f.id; let last = $last) {
                @let a = actual(f);
                <details
                  class="fu"
                  [open]="last"
                  [attr.data-testid]="'pi-d-fu-' + f.sequence"
                  [attr.aria-label]="'Follow-up ' + f.sequence"
                >
                  <summary>
                    <strong>#{{ f.sequence }} {{ f.kind }}</strong>
                    <rk-chip [state]="followUpState(f.status)" size="sm" />
                    <span class="muted">{{ stamp(f.atUtc) }}</span>
                    <span>actual net {{ signed(a.net) }}</span>
                    <span class="muted">{{ paths(f).length }} shadow path(s)</span>
                  </summary>
                  <div class="fu__body">
                    <p class="small muted">
                      Window {{ utc(f.windowFromUtc) }} → {{ utc(f.windowToUtc) }}
                      @if (f.statusReason) {
                        · {{ f.statusReason }}
                      }
                    </p>
                    <div class="pi-pair">
                      <div
                        class="side side--actual"
                        [attr.data-testid]="'pi-d-fu-actual-' + f.sequence"
                      >
                        <h4>Actual — the live account (recorded)</h4>
                        <p>
                          Net <strong>{{ signed(a.net) }}</strong> · costs {{ signed(a.costs) }} ·
                          {{ a.fills ?? '—' }} closed fill(s)
                          @if (a.openAtDecision !== null) {
                            · {{ a.openAtDecision }} open at the decision
                          }
                        </p>
                        <!-- The live account's closed fills ARE the record: recorded, never hypothetical. -->
                        <p class="small" [attr.data-testid]="'pi-d-fu-actual-fills-' + f.sequence">
                          Fill origin: {{ actualFills(a.fills) ?? 'fill count not recorded' }}
                        </p>
                        <p class="small">
                          Replay of the live policy against them: residual
                          {{ signed(f.replayResidual) }} —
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
                        @for (n of a.notes; track $index) {
                          <p class="small muted">{{ n }}</p>
                        }
                      </div>
                      <div
                        class="side side--hyp"
                        [attr.data-testid]="'pi-d-fu-hypothetical-' + f.sequence"
                      >
                        <h4>Hypothetical — shadow paths (replayed, never filled)</h4>
                        @if (paths(f).length) {
                          <div
                            class="rk-table-wrap"
                            tabindex="0"
                            role="region"
                            [attr.aria-label]="
                              'Hypothetical paths of follow-up ' + f.sequence + ' table'
                            "
                          >
                            <table class="rk-table">
                              <caption class="sr-only">
                                Every shadowed path from the frozen start, hypothetical
                              </caption>
                              <thead>
                                <tr>
                                  <th scope="col">Path</th>
                                  <th scope="col" class="num">Net</th>
                                  <th scope="col" class="num">vs previous</th>
                                  <th scope="col" class="num">Max DD</th>
                                  <th scope="col">Fills (origin · refused)</th>
                                </tr>
                              </thead>
                              <tbody>
                                @for (p of paths(f); track p.ordinal) {
                                  <tr>
                                    <th scope="row">
                                      {{ p.label }}
                                      <div class="small muted">{{ p.role }}</div>
                                    </th>
                                    <td class="num">{{ signed(p.net) }}</td>
                                    <td class="num">
                                      {{ signed(p.netEffect) }}
                                      @if (p.firstDivergence) {
                                        <div class="small muted"
                                          >first: {{ p.firstDivergence }}</div
                                        >
                                      }
                                    </td>
                                    <td class="num">
                                      {{
                                        p.maxDrawdownPct !== null
                                          ? p.maxDrawdownPct.toFixed(2) + ' %'
                                          : '—'
                                      }}
                                    </td>
                                    <td
                                      class="small"
                                      [attr.data-testid]="
                                        'pi-d-fu-path-fills-' + f.sequence + '-' + p.ordinal
                                      "
                                    >
                                      {{ pathFills(p) }}
                                      <rk-chip tone="warn" label="replayed path" size="sm" />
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
                        class="rk-table-wrap"
                        tabindex="0"
                        role="region"
                        [attr.aria-label]="'Assumptions at follow-up ' + f.sequence + ' table'"
                      >
                        <table
                          class="rk-table"
                          [attr.data-testid]="'pi-d-fu-assumptions-' + f.sequence"
                        >
                          <caption class="sr-only">
                            Assumptions: whether each holds, when the data broke it and when a
                            follow-up saw it
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Assumption</th>
                              <th scope="col">Holds</th>
                              <th scope="col">Broken (UTC)</th>
                              <th scope="col">Detected (UTC)</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (x of assumptions(f); track x.key) {
                              <tr>
                                <th scope="row">
                                  <code>{{ x.key }}</code>
                                  <div class="small muted">{{ x.evidence }}</div>
                                </th>
                                <td>
                                  <rk-chip
                                    [tone]="x.holds ? 'ok' : 'bad'"
                                    [label]="x.holds ? 'holds' : 'broken'"
                                    size="sm"
                                  />
                                </td>
                                <td>{{ utc(x.brokenAtUtc) }}</td>
                                <td>{{ utc(x.detectedAtUtc) }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    }
                  </div>
                </details>
              } @empty {
                @if (followUps().status === 'ready') {
                  <rk-state
                    status="empty"
                    [compact]="true"
                    title="No follow-up yet."
                    message="The shadow worker writes one each interim checkpoint on the decision's clock."
                  />
                }
              }
            </rk-section>

            <rk-section
              title="Score at the horizon"
              hint="Retrieval, numbers, interpretation and action are scored separately — never blended — and 'would doing nothing have been better' is its own answer."
              testId="pi-d-score"
            >
              @if (d.score; as s) {
                <p>
                  <span data-testid="pi-d-outcome"
                    ><rk-chip [state]="outcomeState(s.outcome)"
                  /></span>
                  <span class="small muted">
                    {{ s.prospective ? 'prospective' : 'NOT prospective — shown, never counted' }}
                    · scored {{ stamp(s.scoredAtUtc) }}</span
                  >
                </p>
                <rk-fact-grid [facts]="scoreFacts()" [columns]="3" />
                <p class="sub-k">The four scores (0 to 1, higher is better)</p>
                <ul class="scores" data-testid="pi-d-scores">
                  @for (r of scores(); track r.key) {
                    <li>
                      <span>{{ r.label }}</span>
                      <strong [attr.data-testid]="'pi-d-score-' + r.key">{{
                        r.value.toFixed(2)
                      }}</strong>
                      <span class="pi-bar" aria-hidden="true"
                        ><span [style.width.%]="r.value * 100"></span
                      ></span>
                    </li>
                  }
                </ul>
                <p data-testid="pi-d-nothing">
                  <strong>Would doing nothing have been better?</strong> {{ nothing() }}
                </p>
                @if (explanationFacts().facts.length || explanationFacts().raw) {
                  <p class="sub-k">Explanation (from stored numbers)</p>
                  @if (explanationFacts().facts.length) {
                    <rk-fact-grid [facts]="factsOf(explanationFacts())" [columns]="2" />
                  }
                  @if (mechanismFacts().facts.length) {
                    <rk-fact-grid [facts]="factsOf(mechanismFacts())" [columns]="2" />
                  }
                  @if (explanationFacts().raw; as r) {
                    <details class="raw">
                      <summary>Raw engine record</summary>
                      <pre>{{ r }}</pre>
                    </details>
                  }
                }
              } @else {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="Not scored yet"
                  [message]="
                    'A score is refused before the decision’s horizon (' +
                    utc(d.horizonEndUtc) +
                    '); the scoring worker writes it after that.'
                  "
                />
              }
            </rk-section>

            <rk-section
              title="Frozen state at the decision instant"
              hint="Every shadow path replays from this start; nothing here changes later."
              testId="pi-d-state"
            >
              <rk-fact-grid [facts]="stateFacts()" [columns]="4" />
              @if (contextFacts().facts.length) {
                <p class="sub-k">Context</p>
                <rk-fact-grid [facts]="factsOf(contextFacts(), true)" [columns]="4" />
              }
              @if (evidenceFacts().facts.length) {
                <p class="sub-k">Evidence identity</p>
                <rk-fact-grid [facts]="factsOf(evidenceFacts())" [columns]="4" />
              }
              <details class="raw">
                <summary>
                  Raw engine record (state, context, evidence identity){{
                    nestedNames().length ? ' — also ' + nestedNames().join(', ') : ''
                  }}
                </summary>
                <pre>{{ rawState() }}</pre>
              </details>
            </rk-section>

            <app-pi-proposal-refusals [decisionId]="d.id" />
          </div>
        }

        <ng-container rkRail>
          @if (decision(); as d) {
            <rk-section title="Related records" testId="pi-d-related">
              <ul class="links">
                <li>
                  <span class="k">Account</span>
                  <a [routerLink]="accountRoute(d.tradingAccountId)"
                    >Account #{{ d.tradingAccountId }}</a
                  >
                </li>
                @if (d.appliedAtUtc) {
                  <li>
                    <span class="k">Allocation (live)</span>
                    <a [routerLink]="allocationRoute(d.tradingAccountId)">Open the allocation</a>
                  </li>
                }
                <li>
                  <span class="k">Comparison</span>
                  <a [routerLink]="comparisonRoute(d.comparisonId)">#{{ d.comparisonId }}</a>
                </li>
                <li>
                  <span class="k">Proposal</span>
                  @switch (link(d.proposalId, d.proposalLink)) {
                    @case ('linked') {
                      <a [routerLink]="proposalRoute(d.proposalId)">proposal #{{ d.proposalId }}</a>
                    }
                    @case ('withheld') {
                      <span class="small muted" data-testid="pi-d-proposal-hidden"
                        >proposal: {{ withheld }}</span
                      >
                    }
                    @case ('none') {
                      <span class="small muted" data-testid="pi-d-proposal-none"
                        >proposal: none</span
                      >
                    }
                    @default {
                      <span class="small muted" data-testid="pi-d-proposal-hidden"
                        >proposal: {{ hidden }}</span
                      >
                    }
                  }
                </li>
                <li>
                  <span class="k">Commission</span>
                  @switch (link(d.commissionId, d.commissionLink)) {
                    @case ('linked') {
                      <a [routerLink]="commissionRoute(d.commissionId)"
                        >commission #{{ d.commissionId }}</a
                      >
                    }
                    @case ('withheld') {
                      <span class="small muted" data-testid="pi-d-commission-hidden"
                        >commission: {{ withheld }}</span
                      >
                    }
                    @case ('none') {
                      <span class="small muted" data-testid="pi-d-commission-none"
                        >commission: none</span
                      >
                    }
                    @default {
                      <span class="small muted" data-testid="pi-d-commission-hidden"
                        >commission: {{ hidden }}</span
                      >
                    }
                  }
                </li>
                <li>
                  <span class="k">Objective</span>
                  <a [routerLink]="objectiveRoute(d.tradingAccountId)"
                    >v{{ d.objectiveVersion ?? '—' }}</a
                  >
                </li>
                <li>
                  <span class="k">This account</span>
                  <a
                    routerLink="/portfolio-intelligence/decisions"
                    [queryParams]="{ accountId: d.tradingAccountId }"
                    >Its decisions</a
                  >
                </li>
                <li>
                  <span class="k">Scorecard</span>
                  <a [routerLink]="scorecardRoute(d.tradingAccountId)">Account scorecard</a>
                </li>
              </ul>
            </rk-section>

            <rk-section
              title="What this means"
              hint="Read from this decision only; the portfolio acts on its own."
              testId="pi-d-hints"
            >
              <ul class="hints">
                @for (h of hints(); track $index) {
                  <li class="hint" [class]="'hint t-' + h.tone">
                    <span class="hint__g" aria-hidden="true">{{ glyph(h.tone) }}</span>
                    <span>{{ h.text }}</span>
                  </li>
                }
              </ul>
            </rk-section>

            <rk-section title="Provenance">
              <div class="prov">
                <rk-chip kind="fact" key="decision" [label]="'#' + d.id" [mono]="true" />
                <rk-chip kind="fact" key="v" [label]="d.version" [mono]="true" />
                @if (d.stateDigest) {
                  <rk-chip kind="fact" key="state" [label]="d.stateDigest" [mono]="true" />
                }
                <rk-chip kind="fact" key="source" [label]="d.source" />
                <rk-chip kind="fact" key="recorded" [label]="stamp(d.recordedAtUtc)" />
                @if (d.environmentKey) {
                  <rk-chip kind="fact" key="environment" [label]="d.environmentKey" [mono]="true" />
                }
              </div>
            </rk-section>
          }
        </ng-container>
      </rk-page-shell>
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
  readonly stamp = (iso: string | null | undefined) => utcStamp(iso);
  readonly comparisonRoute = piRoute.comparison;
  readonly proposalRoute = piRoute.proposal;
  readonly commissionRoute = piRoute.commission;
  accountRoute(id: number) {
    return piAccountRoute(id);
  }
  allocationRoute(id: number) {
    return piAccountRoute(id, 'allocation');
  }
  objectiveRoute(id: number) {
    return piAccountRoute(id, 'objective');
  }
  scorecardRoute(id: number) {
    return piAccountRoute(id, 'scorecard');
  }
  /** Every amount on this page is in the account's currency. */
  signed(v: number | null | undefined): string {
    return amount(v, this.currency());
  }
  readonly dispositionText = DISPOSITION_TEXT;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioDecision>>(LOADING);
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
  readonly scores = computed(() =>
    this.decision()?.score ? scoreRows(this.decision()!.score!) : [],
  );
  readonly nothing = computed(() =>
    this.decision()?.score ? doingNothingText(this.decision()!.score!, this.currency()) : '',
  );
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), HALT_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), HALT_WORD));

  // ── engine documents as typed facts (never a JSON cell) ──
  readonly predictionFacts = computed(() => docFacts(this.decision()?.prediction, {}, ['options']));
  readonly reversalFacts = computed(() =>
    docFacts(this.decision()?.reversalCondition, { if: 'Reverse if' }),
  );
  readonly contextFacts = computed(() => docFacts(this.decision()?.stateContext));
  readonly evidenceFacts = computed(() => docFacts(this.decision()?.evidenceIdentity));
  readonly explanationFacts = computed(() => docFacts(this.decision()?.score?.explanation));
  readonly mechanismFacts = computed(() =>
    docFacts(this.decision()?.score?.mechanism, {
      expected: 'Expected mechanism',
      observed: 'Observed mechanism',
    }),
  );
  private readonly frozen = computed(() => docFacts(this.decision()?.state));
  readonly nestedNames = computed(() => [
    ...this.frozen().nested,
    ...this.contextFacts().nested,
    ...this.evidenceFacts().nested,
  ]);
  readonly rawState = computed(() => {
    const d = this.decision();
    return JSON.stringify(
      {
        state: d?.state ?? null,
        stateContext: d?.stateContext ?? null,
        evidenceIdentity: d?.evidenceIdentity ?? null,
      },
      null,
      2,
    );
  });
  readonly stateFacts = computed<RkFact[]>(() => {
    const d = this.decision();
    if (!d) return [];
    return [
      {
        label: 'State digest',
        value: d.stateDigest ?? null,
        mono: true,
        hint: 'Every shadow path replays from this start.',
      },
      ...this.factsOf(this.frozen(), true),
    ];
  });

  /** Typed facts → kit facts; numeric money-like keys get the account currency as their unit. */
  factsOf(df: DocFacts, money = false): RkFact[] {
    const cur = this.currency();
    return df.facts.map((f) => {
      const n = Number(f.value);
      const isNum = f.value !== '' && Number.isFinite(n) && /^-?\d/.test(f.value);
      return {
        label: f.label,
        value: isNum ? num(n) : f.value,
        unit: money && isNum && cur && MONEY_KEY.test(f.key) ? cur : undefined,
        empty: 'not sent',
      };
    });
  }

  // ── header ──
  readonly title = computed(() => {
    const d = this.decision();
    if (!d) return `Decision #${this.raw}`;
    const disp = DISPOSITION_TEXT[d.disposition] ?? spaced(String(d.disposition));
    return d.objectivePurpose ? `${disp} — ${d.objectivePurpose}` : disp;
  });
  readonly eyebrow = computed(() => {
    const d = this.decision();
    return d
      ? `Decision #${d.id} · Account #${d.tradingAccountId} · ${spaced(String(d.disposition))}`
      : 'Portfolio Intelligence · Decision';
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.decision();
    if (!d) return [{ label: 'Decisions', route: '/portfolio-intelligence/decisions' }];
    const crumbs: RkCrumb[] = [
      {
        kind: 'Account',
        label: `#${d.tradingAccountId}`,
        route: piAccountRoute(d.tradingAccountId)!,
      },
      {
        kind: 'Comparison',
        label: `#${d.comparisonId}`,
        route: piRoute.comparison(d.comparisonId)!,
      },
    ];
    const pl = linkStateOf(d.proposalId, d.proposalLink);
    if (pl === 'linked')
      crumbs.push({
        kind: 'Proposal',
        label: `#${d.proposalId}`,
        route: piRoute.proposal(d.proposalId)!,
      });
    else if (pl === 'withheld' || pl === 'unknown')
      crumbs.push({ kind: 'Proposal', label: '', withheld: true });
    crumbs.push({ kind: 'Decision', label: `#${d.id}` });
    return crumbs;
  });
  readonly facts = computed<RkFact[]>(() => {
    const d = this.decision();
    if (!d) return [];
    const cur = this.currency();
    const f: RkFact[] = [
      {
        label: 'Account',
        value: `#${d.tradingAccountId}`,
        route: piAccountRoute(d.tradingAccountId)!,
      },
      {
        label: 'Comparison',
        value: `#${d.comparisonId}`,
        route: piRoute.comparison(d.comparisonId)!,
      },
      // Contract §8: the decision's (newest) application, with its status; absent from an older engine.
      ...(d.applicationId !== undefined
        ? [
            {
              label: 'Application',
              value: d.applicationId ? `#${d.applicationId}` : null,
              route: piRoute.application(d.applicationId) ?? undefined,
              aside: d.applicationStatus ?? undefined,
              empty: 'none',
              testId: 'pi-d-application',
            } satisfies RkFact,
          ]
        : []),
      { label: 'Authority at decision', value: d.levelAtDecision },
      { label: 'Change proposed', value: d.proposedChange ? 'yes' : 'no' },
      {
        label: 'Objective',
        value: d.objectiveVersion === null ? null : `v${d.objectiveVersion}`,
        aside: d.objectivePurpose || undefined,
        route:
          d.objectiveVersion === null
            ? undefined
            : piAccountRoute(d.tradingAccountId, 'objective')!,
      },
      {
        label: 'Minimum worthwhile change',
        value: num(d.minimumWorthwhileChange),
        unit: cur ?? 'in the account currency',
      },
      {
        label: 'Horizon',
        value: d.horizonTradingDays,
        unit: 'trading days',
        aside: d.horizonClock || undefined,
      },
      { label: 'Shadow window (UTC)', value: `${utc(d.shadowFromUtc)} → ${utc(d.horizonEndUtc)}` },
      { label: 'Market environment', value: d.environmentKey || null, mono: true },
      { label: 'Recorded', value: utcStamp(d.recordedAtUtc), aside: 'stamped by the database' },
    ];
    if (d.haltedAtUtc) f.push({ label: 'Halted', value: utcStamp(d.haltedAtUtc) });
    if (d.expiredAtUtc)
      f.push({
        label: 'Expired',
        value: utcStamp(d.expiredAtUtc),
        aside: d.expiryReason ?? undefined,
      });
    if (d.statusReason) f.push({ label: 'Status', value: d.statusReason, wide: true });
    return f;
  });

  /** The latest follow-up the shadow worker computed (for "realised so far"). */
  private readonly latestFollowUp = computed(() => {
    const s = this.followUps();
    const list = s.status === 'ready' ? (s.data ?? []) : [];
    return list.length ? [...list].sort((a, b) => b.sequence - a.sequence)[0] : null;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.decision();
    if (!d) return [];
    const cur = this.currency() ?? undefined;
    const o = headlineOption(d.options);
    const el = horizonElapsed(d);
    const fu = this.latestFollowUp();
    const act = fu ? actualAccount(fu) : null;
    const k: RkKpi[] = [
      {
        label: o?.role === 'Proposal' ? 'Expected effect (proposal)' : 'Expected effect',
        value: o ? this.plain(o.expectedEffect) : null,
        unit: cur,
        caption:
          o && o.predictedLow !== null && o.predictedHigh !== null
            ? `90 % interval [${this.plain(o.predictedLow)}, ${this.plain(o.predictedHigh)}]`
            : 'no interval registered',
        testId: 'pi-d-k-expected',
      },
      {
        label: 'P(benefit)',
        value: o?.probabilityBeneficial == null ? null : pct(o.probabilityBeneficial, 0),
        caption:
          o?.probabilityBeneficial == null ? 'not registered' : 'registered before the outcome',
      },
      {
        label: 'Horizon elapsed',
        value: el === null ? null : `${Math.round(el * 100)} %`,
        caption: `of the shadow window (calendar time) · ${d.horizonTradingDays} trading days`,
      },
      {
        label: 'Follow-ups',
        value: d.followUpCount,
        unit: 'checkpoints',
        caption: d.lastFollowUpAtUtc ? `last ${utcStamp(d.lastFollowUpAtUtc)}` : 'none yet',
      },
      {
        label: 'Realised so far (live account)',
        value: act && act.net !== null ? this.plain(act.net) : null,
        unit: act && act.net !== null ? cur : undefined,
        caption: fu ? `recorded at follow-up #${fu.sequence}` : 'no follow-up yet',
        deltaTone:
          act?.net == null ? undefined : act.net > 0 ? 'good' : act.net < 0 ? 'bad' : 'neutral',
      },
      {
        label: 'Score',
        value: d.score ? (OUTCOME_TEXT[d.score.outcome] ?? spaced(d.score.outcome)) : 'not scored',
        caption: d.score
          ? `scored ${utcStamp(d.score.scoredAtUtc)}`
          : `refused before ${utc(d.horizonEndUtc)}`,
        tone: d.score ? kitTone(OUTCOME_TONE[d.score.outcome]) : undefined,
      },
    ];
    return k;
  });

  readonly scoreFacts = computed<RkFact[]>(() => {
    const s = this.decision()?.score;
    if (!s) return [];
    const cur = this.currency() ?? undefined;
    return [
      {
        label: 'Realised effect',
        value: this.plain(s.netEffect),
        unit: s.netEffect === null ? undefined : cur,
      },
      {
        label: 'Expected effect',
        value: this.plain(s.expectedEffect),
        unit: s.expectedEffect === null ? undefined : cur,
      },
      {
        label: '90 % interval',
        value:
          s.predictedLow === null || s.predictedHigh === null
            ? null
            : `[${this.plain(s.predictedLow)}, ${this.plain(s.predictedHigh)}]`,
        unit: cur,
      },
      {
        label: 'Interval',
        value: s.intervalHit === null ? 'not judged' : s.intervalHit ? 'hit' : 'missed',
      },
      {
        label: 'P(benefit) registered',
        value: s.probabilityBeneficial === null ? null : pct(s.probabilityBeneficial, 0),
      },
      {
        label: 'Brier component',
        value: s.brierComponent === null ? null : s.brierComponent.toFixed(3),
        aside: 'lower is better',
      },
    ];
  });

  readonly hints = computed<{ tone: RkTone; text: string }[]>(() => {
    const d = this.decision();
    if (!d) return [];
    const h: { tone: RkTone; text: string }[] = [];
    if (d.appliedAtUtc)
      h.push({
        tone: 'bad',
        text: `This decision changed the live account's allocation at ${utc(d.appliedAtUtc)}. Halting it queues the revert of that change.`,
      });
    else
      h.push({
        tone: 'ok',
        text: 'Observe only: nothing of this decision was applied; the account runs the policy it ran before.',
      });
    if (d.score)
      h.push({
        tone: kitTone(OUTCOME_TONE[d.score.outcome]),
        text: `Scored ${OUTCOME_TEXT[d.score.outcome] ?? d.score.outcome}. ${doingNothingText(d.score, this.currency())}`,
      });
    else
      h.push({
        tone: 'info',
        text: `Not scored yet: the score is refused before ${utc(d.horizonEndUtc)}; follow-ups so far: ${d.followUpCount}.`,
      });
    if (d.quantityViolations > 0)
      h.push({
        tone: 'bad',
        text: `${d.quantityViolations} number(s) did not re-derive from the stored comparison — this withholds P2.`,
      });
    else if (d.haltedAtUtc)
      h.push({
        tone: 'neutral',
        text: `Halted at ${utc(d.haltedAtUtc)} — it stays in every scorecard denominator as unresolved.`,
      });
    return h.slice(0, 3);
  });

  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }
  statusState(s: string): RkState {
    return { tone: kitTone(DECISION_STATUS_TONE[s]), label: spaced(s) };
  }
  outcomeState(o: string): RkState {
    return { tone: kitTone(OUTCOME_TONE[o]), label: OUTCOME_TEXT[o] ?? spaced(o) };
  }
  followUpState(s: string): RkState {
    return {
      tone: s === 'Computed' ? 'ok' : s === 'Unreconstructable' ? 'bad' : 'warn',
      label: spaced(s),
    };
  }
  /** A signed figure without the unit (the KPI / fact carries the unit). */
  private plain(v: number | null | undefined): string | null {
    const t = amount(v, null);
    return t === '—' ? null : t;
  }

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
        this.readAt.set(new Date().toISOString());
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
