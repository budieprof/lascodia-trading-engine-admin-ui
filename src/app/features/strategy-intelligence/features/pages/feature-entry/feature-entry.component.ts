import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import type { PagedData } from '@core/api/api.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  shortSha,
  signed,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkTimelineItem,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { idempotencyKey } from '@features/portfolio-intelligence/services/pi-author-api.service';

import {
  FC_AREA,
  PARITY_TEXT,
  POST_DECISION_ANCHORS,
  PREDICTOR_STATUS_TEXT,
  TIMING_TEXT,
  VERDICT_LABEL,
  availabilityText,
  emptyEvaluation,
  equivalentsText,
  notScanned,
  evaluationBody,
  evaluationKeyPrefix,
  evaluationIntent,
  evaluationOutcome,
  evaluationProblems,
  evaluationResultOf,
  evaluationStatusState,
  evaluationVerdictState,
  labelledFacts,
  lineageOf,
  noveltyOf,
  parityState,
  pooledDeltaText,
  predictorState,
  searchOf,
  studyIdOfKey,
  timingReasonsOf,
  timingState,
  trialsText,
  valueText,
  windowsImprovedText,
  type EvaluationDraft,
  type EvaluationIntent,
  type EvaluationOutcome,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';
import type {
  FeatureCatalogEntry,
  FeatureEquivalence,
  FeatureEvaluableRevision,
  FeatureEvaluation,
} from '../../types/feature.types';

interface EquivalentRow {
  id: number | null;
  otherKey: string;
  otherEntryId: number | null;
  otherName: string | null;
  method: string;
  rho: string;
  inverse: boolean;
  renamed: boolean;
  market: string;
  population: string;
  rows: string;
  known: string;
}

interface EvidenceRow {
  e: FeatureEvaluation;
  pooled: string;
  improved: string;
}

/**
 * One catalogue entry (`entries/{id}`): what is this feature, can it be used as a predictor, where did it come from,
 * and has it earned its place? The meaning and falsifier lead; then the timing class with every reason, the lineage
 * (inputs with anchors and units, calendars, versions), the evidence (add/remove evaluations with their pooled Brier Δ),
 * the equivalents — REPORTED, never merged — with their population, the search accounting (unknown trials are
 * "unknown", never 0) and the operational history as labelled facts. The rail links the Studio study / revisions, the
 * symbolic source, the counterpart / implementation entries, the filtered lists and the research ledger.
 * `smx.manage` may queue an add/remove evaluation (charges 2 trials; one idempotency key per opening and pick); it is not
 * offered for a DIAGNOSTIC feature. A private study's feature reads "not found" to anyone who cannot open the study.
 */
@Component({
  selector: 'app-feature-entry',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkFactGridComponent,
    RkChipComponent,
    RkStateComponent,
    RkSkeletonComponent,
    RkTimelineComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text-primary);
      }
      .lede.falsifier {
        color: var(--text-secondary);
      }
      .reason-why {
        font-size: 11.5px;
        color: var(--text-secondary);
        max-width: 34ch;
      }
      .reasons {
        margin: 6px 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12.5px;
      }
      .reasons .g {
        display: inline-block;
        width: 14px;
        font-size: 9px;
      }
      .g-ok {
        color: var(--rk-tone-ok);
      }
      .g-warn {
        color: var(--rk-tone-warn);
      }
      .rk-table-wrap {
        overflow: auto;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .rk-table td,
      .rk-table th {
        white-space: nowrap;
        vertical-align: top;
      }
      .rk-table td.wrap {
        white-space: normal;
        min-width: 160px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .muted {
        color: var(--text-secondary);
      }
      p {
        margin: 0 0 8px;
        font-size: 13px;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      a:not(.btn):not(.rk-chip) {
        color: var(--accent);
        /* Links in text look like links (WCAG 1.4.1): a quiet underline, firmer on hover. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      a:not(.btn):not(.rk-chip):hover {
        text-decoration-color: currentColor;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
      .sub {
        margin-top: 12px;
      }
      .note {
        margin: 0 0 10px;
        padding: 8px 12px;
        font-size: 12.5px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-left-width: 3px;
        border-radius: 8px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .note--warn {
        border-left-color: var(--rk-tone-warn);
      }
      .note--neutral {
        border-left-color: var(--rk-tone-neutral);
      }
      .composer {
        margin: 0 0 12px;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 10px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .composer h4 {
        margin: 0 0 8px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .composer-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 8px 12px;
      }
      .composer label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .composer .check {
        flex-direction: row;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        color: var(--text-primary);
      }
      .composer fieldset {
        margin: 8px 0 0;
        padding: 6px 10px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        min-width: 0;
      }
      .composer legend {
        font-size: 11.5px;
        color: var(--text-secondary);
        padding: 0 4px;
      }
      .outputs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
      }
      .composer-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
      }
      .pick {
        margin: 8px 0 0;
        font-size: 12.5px;
      }
      .problem {
        margin: 4px 0 0;
        font-size: 12px;
        color: var(--rk-tone-bad);
      }
      .cons {
        margin: 8px 0 4px;
        display: grid;
        gap: 2px;
        font-size: 13px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 0;
      }
      .ops {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .ops li {
        padding-bottom: 10px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .ops li:last-child {
        border-bottom: 0;
        padding-bottom: 0;
      }
      .op-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        margin-bottom: 6px;
        font-size: 12.5px;
      }
      .rail-list {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .section-links {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        margin-top: 8px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <rk-skeleton shape="facts" [count]="9" label="Loading the feature…" />
      <rk-skeleton shape="table" [count]="5" />
    }
    @if (state().data; as d) {
      @let s = d.summary;
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="'Feature · ' + s.kind + ' · v' + s.version + ' · ' + s.featureKey"
        [title]="s.displayName"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Evidence at a glance"
        [asOf]="kpis().length ? readAt() : undefined"
        [source]="kpis().length ? 'derived from the evaluations on this entry' : null"
        [rail]="true"
        testId="fc-e-summary"
      >
        <ng-container rkStatus>
          <span data-testid="fc-e-timing"><rk-chip [state]="timing$(s.timingClass)" /></span>
          <rk-chip [state]="predictor$(s.predictorStatus)" />
          <rk-chip [state]="parity$(s.servingParity)" />
          @if (!s.isCurrent) {
            <rk-chip
              tone="neutral"
              label="Superseded"
              [route]="d.supersededByEntryId ? [area, 'entries', d.supersededByEntryId] : null"
            />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [disabled]="!!queueBlocked() || busy()"
            [attr.aria-expanded]="composerOpen()"
            (click)="openComposer()"
            data-testid="fc-e-eval-open"
          >
            Queue evaluation…
          </button>
          @if (queueBlocked(); as why) {
            <span class="reason-why" data-testid="fc-e-eval-reason">{{ why }}</span>
          }
        </ng-container>
        <div rkLede data-testid="fc-e-facts">
          <p class="lede" data-testid="fc-e-meaning">{{ d.meaning }}</p>
          <p class="lede falsifier">Falsified by: {{ d.falsifiedBy ?? 'not stated' }}</p>
        </div>

        <ng-container rkNotice>
          @if (!s.isCurrent) {
            <p class="note note--neutral" role="status" data-testid="fc-e-superseded">
              Version {{ s.version }} is superseded by a later version; its history is kept.
              @if (d.supersededByEntryId) {
                <a [routerLink]="[area, 'entries', d.supersededByEntryId]">Open the next version</a>
              }
            </p>
          }
          @if (refreshError(); as m) {
            <rk-state
              status="error"
              title="Could not refresh — showing the last answer"
              [message]="m"
              [compact]="true"
              (retry)="load(true)"
            />
          }
        </ng-container>

        <rk-section
          [title]="
            s.timingClass === 'Diagnostic' ? 'Why it is a diagnostic' : 'Why it is a predictor'
          "
          hint="Decided by code (timing-v1) from each input's availability anchor, offset and publication delay."
          testId="fc-e-reasons"
        >
          <p data-testid="fc-e-timing-text">{{ timingText[s.timingClass] ?? s.timingClass }}</p>
          <ul class="reasons">
            @for (r of reasons(); track $index) {
              <li>
                <span
                  class="g"
                  [class]="'g ' + (isAfter(r) ? 'g-warn' : 'g-ok')"
                  aria-hidden="true"
                  >{{ isAfter(r) ? '▲' : '●' }}</span>{{ r }}
              </li>
            } @empty {
              <li class="muted">No reason recorded.</li>
            }
          </ul>
          <p class="muted">
            Latest availability: {{ availability(d.latestAvailabilityMinutes) }}.
          </p>
        </rk-section>

        <rk-section
          title="Lineage"
          hint="Where every input comes from and when it is known."
          testId="fc-e-lineage"
        >
          @if (lineage(); as l) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Lineage inputs table">
              <table class="rk-table">
                <caption class="sr-only">
                  Inputs with their availability anchor, offset, publication delay and lookback
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Input</th>
                    <th scope="col">Symbol</th>
                    <th scope="col">Timeframe</th>
                    <th scope="col">Anchor</th>
                    <th scope="col" class="num">Offset (min)</th>
                    <th scope="col" class="num">Publication delay (min)</th>
                    <th scope="col" class="num">Lookback (bars)</th>
                    <th scope="col">Revision</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of l.inputs; track $index) {
                    <tr>
                      <td
                        ><code>{{ i.source }}.{{ i.field }}</code></td
                      >
                      <td>{{ i.symbol ?? 'the feature’s' }}</td>
                      <td>{{ i.timeframe ?? 'the feature’s' }}</td>
                      <td>
                        {{ i.anchor }}
                        <span class="muted">({{ anchorSide(i.anchor) }})</span>
                      </td>
                      <td class="num">{{ signedMin(i.offsetMinutes) }}</td>
                      <td class="num">
                        {{
                          i.publicationDelayMinutes === null ||
                          i.publicationDelayMinutes === undefined
                            ? 'none stated'
                            : num(i.publicationDelayMinutes)
                        }}
                      </td>
                      <td class="num">{{
                        i.lookbackBars === null || i.lookbackBars === undefined
                          ? '—'
                          : num(i.lookbackBars)
                      }}</td>
                      <td>{{ i.revision ?? 'as recorded' }}</td>
                      <td class="wrap">{{ i.note ?? '—' }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="9" class="muted">No input declared.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="sub"><rk-fact-grid [facts]="lineageFacts()" [columns]="3" /></div>
          } @else {
            <p class="muted">No lineage recorded.</p>
          }
        </rk-section>

        <rk-section
          title="Evidence: add/remove evaluations"
          [count]="d.evaluations.length"
          countNoun="evaluations"
          hint="Brier Δ = with − without on identical windows of development data (negative improves); the holdout is never loaded."
          testId="fc-e-evaluations"
        >
          @if (s.timingClass === 'Diagnostic') {
            <p class="note note--warn" role="note" data-testid="fc-e-diagnostic-note">
              No evaluation can be queued: this feature is a diagnostic and the engine refuses to
              evaluate it as a predictor (FR-X12). Evaluate its predictor variant instead.
              @if (d.counterpartFeatureKey) {
                @if (d.counterpartEntryId) {
                  <a
                    [routerLink]="[area, 'entries', d.counterpartEntryId]"
                    data-testid="fc-e-counterpart-link"
                    ><code>{{ d.counterpartFeatureKey }}</code></a
                  >
                } @else {
                  <code data-testid="fc-e-counterpart-missing">{{ d.counterpartFeatureKey }}</code>
                  <span class="muted">(not catalogued, or hidden from you)</span>
                }
              }
            </p>
          }

          @if (composerOpen()) {
            <form
              class="composer"
              (submit)="$event.preventDefault(); review()"
              aria-labelledby="fc-e-eval-h"
              data-testid="fc-e-eval-form"
            >
              <h4 id="fc-e-eval-h">Queue an add/remove evaluation of {{ s.displayName }}</h4>
              <div class="composer-grid">
                <label>
                  Find a revision
                  <input
                    class="input"
                    name="revsearch"
                    type="search"
                    maxlength="120"
                    [(ngModel)]="revisionSearch"
                    (keydown.enter)="$event.preventDefault(); loadRevisions()"
                    (change)="loadRevisions()"
                    data-testid="fc-e-eval-rev-search"
                  />
                </label>
                <label>
                  Studio revision (frozen, with a feature manifest)
                  <select
                    class="input"
                    name="rev"
                    [(ngModel)]="draft.revisionId"
                    (ngModelChange)="pickChanged()"
                    data-testid="fc-e-eval-rev"
                  >
                    <option value="">
                      {{
                        revisions().status === 'loading'
                          ? 'Loading…'
                          : revisions().data?.data?.length
                            ? 'Pick a frozen revision'
                            : 'No frozen revision with a feature manifest'
                      }}
                    </option>
                    @for (r of revisions().data?.data ?? []; track r.revisionId) {
                      <option [value]="'' + r.revisionId">
                        {{ r.label }} · {{ r.symbol ?? 'any symbol' }} {{ r.timeframe ?? '' }} ·
                        frozen
                        {{ stamp(r.frozenAtUtc) }}
                      </option>
                    }
                  </select>
                  <span data-testid="fc-e-eval-rev-count">{{ revisionCount() }}</span>
                </label>
                <label>
                  Symbol (optional)
                  <input
                    class="input"
                    name="sym"
                    maxlength="20"
                    placeholder="the study's symbol"
                    [(ngModel)]="draft.symbol"
                  />
                </label>
                <label>
                  Windows (2–20)
                  <input
                    class="input"
                    type="number"
                    name="win"
                    min="2"
                    max="20"
                    placeholder="default 5"
                    [(ngModel)]="draft.windows"
                    data-testid="fc-e-eval-windows"
                  />
                </label>
              </div>
              @if (studyId(); as sid) {
                <label class="check" style="margin-top: 8px">
                  <input
                    type="checkbox"
                    name="studyOnly"
                    [ngModel]="studyOnly()"
                    (ngModelChange)="studyOnly.set($event); loadRevisions()"
                    data-testid="fc-e-eval-study-only"
                  />
                  Only revisions of this feature's study (#{{ sid }})
                </label>
              }
              @if (pickedRevision(); as r) {
                <p class="pick" data-testid="fc-e-eval-rev-detail">
                  {{ r.label }} — feature sets: {{ r.featureSets.join(', ') || 'none' }} · outputs:
                  {{ r.outputs.join(', ') || 'none' }} ·
                  <a
                    [routerLink]="['/research-studio', r.studyId]"
                    [queryParams]="{ tab: 'history' }"
                    >study #{{ r.studyId }}</a
                  >
                </p>
                @if (r.outputs.length) {
                  <fieldset>
                    <legend>Baseline outputs (none ticked = the study's first feature set)</legend>
                    <div class="outputs">
                      @for (o of r.outputs; track o) {
                        <label class="check">
                          <input
                            type="checkbox"
                            [name]="'base-' + o"
                            [ngModel]="baselinePick().includes(o)"
                            (ngModelChange)="toggleBaseline(o, $event)"
                          />
                          <code>{{ o }}</code>
                        </label>
                      }
                    </div>
                  </fieldset>
                }
              }
              @if (revisions().status === 'error' || revisions().status === 'forbidden') {
                <p class="problem" role="alert">{{ revisions().message }}</p>
              }
              @for (p of evalProblems(); track p) {
                <p class="problem" role="alert">{{ p }}</p>
              }
              <div class="composer-actions">
                <button
                  type="submit"
                  class="btn btn-sm btn-primary"
                  [disabled]="busy()"
                  data-testid="fc-e-eval-start"
                >
                  Review and queue…
                </button>
                <button type="button" class="btn btn-sm" (click)="closeComposer()">Cancel</button>
                <span class="muted"
                  >Charges 2 trials to the research ledger; never loads the holdout.</span
                >
              </div>
            </form>
          }

          @if (notice(); as n) {
            <p
              class="notice"
              [class]="'notice notice--' + n.tone"
              role="status"
              data-testid="fc-e-eval-notice"
            >
              <span>{{ n.text }}</span>
              @if (n.evaluationId) {
                <a [routerLink]="[area, 'evaluations', n.evaluationId]"
                  >evaluation #{{ n.evaluationId }}</a
                >
              }
            </p>
          }

          @if (evidenceRows().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Evaluations of this feature table"
            >
              <table class="rk-table">
                <caption class="sr-only">
                  Add/remove evaluations of this feature with their result
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Evaluation</th>
                    <th scope="col">Direction</th>
                    <th scope="col">Status</th>
                    <th scope="col">Verdict</th>
                    <th scope="col">Study revision</th>
                    <th scope="col">Market</th>
                    <th scope="col" class="num">Windows</th>
                    <th scope="col" class="num">Pooled Brier Δ [95 % CI]</th>
                    <th scope="col" class="num">Windows improved</th>
                    <th scope="col" class="num">Trials</th>
                    <th scope="col">Requested (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of evidenceRows(); track r.e.id) {
                    <tr [attr.data-testid]="'fc-e-ev-' + r.e.id">
                      <td>
                        <a
                          [routerLink]="[area, 'evaluations', r.e.id]"
                          [attr.data-testid]="'fc-e-ev-link-' + r.e.id"
                          >Evaluation #{{ r.e.id }}</a
                        >
                      </td>
                      <td>{{ r.e.direction }}</td>
                      <td class="wrap">
                        <rk-chip [state]="status$(r.e.status)" size="sm" />
                        @if (r.e.refusalReason) {
                          <div class="muted">{{ r.e.refusalReason }}</div>
                        }
                      </td>
                      <td><rk-chip [state]="verdict$(r.e.verdict)" size="sm" /></td>
                      <td>
                        <a
                          [routerLink]="['/research-studio', r.e.researchStudyId]"
                          [queryParams]="{ tab: 'history' }"
                          >Study #{{ r.e.researchStudyId }} · revision
                          {{ r.e.researchStudyRevisionId }}</a
                        >
                      </td>
                      <td>{{ r.e.symbol }} {{ r.e.timeframe }}</td>
                      <td class="num">{{ num(r.e.windows) }}</td>
                      <td class="num">{{ r.pooled }}</td>
                      <td class="num">{{ r.improved }}</td>
                      <td class="num">{{ num(r.e.trials) }}</td>
                      <td class="num">{{ stampNoUtc(r.e.requestedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted">No evaluation yet.</p>
          }
          @if (evidenceFacts().length) {
            <div class="sub" data-testid="fc-e-evidence"
              ><rk-fact-grid [facts]="evidenceFacts()" [columns]="3"
            /></div>
          }
          <div class="section-links">
            <a [routerLink]="[area, 'evaluations']" [queryParams]="{ featureKey: s.featureKey }"
              >All evaluations of this feature</a
            >
          </div>
        </rk-section>

        <rk-section
          title="Equivalents (reported, never merged)"
          [count]="equivalentRows().length || null"
          countNoun="equivalents"
          hint="Identical definition, or the same ranking: Spearman |ρ| ≥ 0.95 on at least 250 common rows."
          testId="fc-e-equivalents"
        >
          @if (equivalentRows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Equivalents table">
              <table class="rk-table">
                <caption class="sr-only">
                  Features equivalent to this one, with the method, statistic and population
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Other feature</th>
                    <th scope="col">Method</th>
                    <th scope="col" class="num">ρ</th>
                    <th scope="col">Mirror</th>
                    <th scope="col">Renamed</th>
                    <th scope="col">Market</th>
                    <th scope="col">Population</th>
                    <th scope="col" class="num">Rows</th>
                    <th scope="col">Known (UTC)</th>
                    <th scope="col">Equivalence</th>
                  </tr>
                </thead>
                <tbody>
                  @for (q of equivalentRows(); track q.otherKey + q.population) {
                    <tr [attr.data-testid]="'fc-e-eq-' + q.otherKey">
                      <td class="wrap">
                        @if (q.otherEntryId) {
                          <a [routerLink]="[area, 'entries', q.otherEntryId]"
                            ><code>{{ q.otherKey }}</code></a
                          >
                        } @else {
                          <code>{{ q.otherKey }}</code>
                        }
                        @if (q.otherName) {
                          <span class="muted"> {{ q.otherName }}</span>
                        }
                      </td>
                      <td>{{ q.method }}</td>
                      <td class="num">{{ q.rho }}</td>
                      <td>{{ q.inverse ? 'mirror image' : '—' }}</td>
                      <td>
                        @if (q.renamed) {
                          <rk-chip tone="info" label="renamed copy" size="sm" />
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>{{ q.market }}</td>
                      <td class="wrap">{{ q.population }}</td>
                      <td class="num">{{ q.rows }}</td>
                      <td class="num">{{ q.known }}</td>
                      <td>
                        @if (q.id) {
                          <a
                            [routerLink]="[area, 'equivalences']"
                            [queryParams]="{ featureKey: s.featureKey }"
                            >#{{ q.id }}</a
                          >
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else if (!novelty().scanned || notScanned(s)) {
            <p class="muted" data-testid="fc-e-not-scanned"
              >Not scanned for equivalents yet: nothing is known about equivalents.</p
            >
          } @else if (novelty().novel) {
            <p data-testid="fc-e-novel">Novel: no equivalent found on the populations scanned.</p>
          } @else {
            <p class="muted">No equivalent recorded.</p>
          }
          <p class="muted">
            Both features stay in the catalogue with their own history; equivalence is evidence, not
            a merge.
          </p>
          <div class="section-links">
            <a [routerLink]="[area, 'equivalences']" [queryParams]="{ featureKey: s.featureKey }"
              >All equivalences of this feature</a
            >
          </div>
        </rk-section>

        <rk-section
          title="Search accounting"
          hint="The search that produced the feature (FR-X13)."
          testId="fc-e-search"
        >
          <rk-fact-grid [facts]="searchFacts()" [columns]="3" />
        </rk-section>

        <rk-section
          title="Operational history"
          [count]="d.operational.length || null"
          countNoun="records"
          hint="Where the feature is used, whether serving agrees with research, and what happens if its source disappears."
          testId="fc-e-operational"
        >
          @if (d.operational.length) {
            <ul class="ops">
              @for (o of d.operational; track o.id) {
                <li [attr.data-testid]="'fc-e-op-' + o.id">
                  <div class="op-head">
                    <strong>{{ stamp(o.observedAtUtc) }}</strong>
                    <rk-chip [state]="parity$(o.servingParity)" size="sm" />
                    <span class="muted">known {{ stamp(o.knownAtUtc) }}</span>
                  </div>
                  <rk-fact-grid
                    [facts]="operationalFacts(o.usage, o.parity, o.sourceLossBehaviour)"
                    [columns]="3"
                  />
                </li>
              }
            </ul>
          } @else {
            <p class="muted"
              >No operational record: the feature is not used by a model or release yet.</p
            >
          }
        </rk-section>

        <ng-container rkRail>
          <rk-section title="Related records" [level]="3">
            <ul class="rail-list">
              @if (studyId(); as sid) {
                <li
                  ><a [routerLink]="['/research-studio', sid]" data-testid="fc-e-study-link"
                    >Studio study #{{ sid }}</a
                  ></li
                >
              }
              @if (d.researchStudyId && d.researchStudyRevisionId) {
                <li>
                  <a
                    [routerLink]="['/research-studio', d.researchStudyId]"
                    [queryParams]="{ tab: 'history', revision: d.researchStudyRevisionId }"
                    data-testid="fc-e-revision-link"
                    >This version's source: study #{{ d.researchStudyId }} · revision
                    {{ d.researchStudyRevisionNumber ?? '#' + d.researchStudyRevisionId }}</a
                  >
                </li>
              }
              @for (rv of revisionLinks(); track rv.key) {
                <li>
                  <a
                    [routerLink]="['/research-studio', rv.studyId]"
                    [queryParams]="{ tab: 'history', revision: rv.revisionId }"
                    >Evaluated on study #{{ rv.studyId }} · revision #{{ rv.revisionId }}</a
                  >
                </li>
              }
              @if (s.kind === 'Symbolic') {
                <li
                  ><a routerLink="/ml-models/symbolic-features"
                    >Symbolic features (the source)</a
                  ></li
                >
              }
              @if (d.counterpartFeatureKey) {
                <li data-testid="fc-e-rail-counterpart">
                  Counterpart:
                  @if (d.counterpartEntryId) {
                    <a [routerLink]="[area, 'entries', d.counterpartEntryId]"
                      ><code>{{ d.counterpartFeatureKey }}</code></a
                    >
                  } @else {
                    <code>{{ d.counterpartFeatureKey }}</code>
                    <span class="muted">— not catalogued, or hidden from you</span>
                  }
                </li>
              }
              @if (d.implementationFeatureKey) {
                <li data-testid="fc-e-rail-implementation">
                  Implemented by:
                  @if (d.implementationEntryId) {
                    <a [routerLink]="[area, 'entries', d.implementationEntryId]"
                      ><code>{{ d.implementationFeatureKey }}</code></a
                    >
                  } @else {
                    <code>{{ d.implementationFeatureKey }}</code>
                    <span class="muted">— not catalogued, or hidden from you</span>
                  }
                </li>
              }
              <li>
                <a [routerLink]="[area, 'evaluations']" [queryParams]="{ featureKey: s.featureKey }"
                  >Evaluations of this feature</a
                >
              </li>
              <li>
                <a
                  [routerLink]="[area, 'equivalences']"
                  [queryParams]="{ featureKey: s.featureKey }"
                  >Equivalences of this feature</a
                >
              </li>
              <li>
                <a routerLink="/research-studio/intelligence/freshness"
                  >Research ledger (freshness)</a
                >
              </li>
            </ul>
          </rk-section>
          <rk-section title="What this means" [level]="3">
            <ul class="rail-list">
              @for (h of hints(); track $index) {
                <li>{{ h }}</li>
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance" [level]="3">
            <div class="chips">
              <rk-chip kind="fact" key="source" [label]="d.sourceRef" [mono]="true" />
              <rk-chip
                kind="fact"
                key="sha"
                [label]="sha(d.definitionDigest)"
                [mono]="true"
                [hint]="d.definitionDigest"
              />
              <rk-chip
                kind="fact"
                key="lineage"
                [label]="lineage()?.version ?? 'not recorded'"
                [mono]="true"
              />
              <rk-chip kind="fact" key="timing" label="timing-v1" [mono]="true" />
            </div>
          </rk-section>
          <rk-section title="Versions" [count]="d.versions.length" countNoun="versions" [level]="3">
            <div data-testid="fc-e-versions">
              <rk-timeline [items]="versionItems()" emptyText="No version recorded." />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    } @else if (state().status !== 'loading') {
      <rk-state
        [panel]="state()"
        permission="smx.read"
        why="the feature catalogue is an smx.read view"
        emptyText="The engine returned nothing for this feature."
        (retry)="load()"
      />
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Queue an add/remove evaluation?"
      [message]="confirmSummary()"
      confirmLabel="Queue evaluation"
      [loading]="busy()"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    >
      <dl class="cons">
        <dt>What changes</dt>
        <dd>An evaluation is queued; the worker scores it on its next pass.</dd>
        <dd>Charges 2 trials to the research ledger.</dd>
        <dt>What does not change</dt>
        <dd>Never loads the holdout; no model, strategy, risk or live score changes.</dd>
        <dt>Undo</dt>
        <dd
          >An evaluation is a kept record and cannot be withdrawn; a repeat of the same pick is
          queued once.</dd
        >
      </dl>
    </app-confirm-dialog>
  `,
})
export class FeatureEntryPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly statusStore = inject(FeatureStatusStore, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = FC_AREA;
  readonly num = num;
  readonly timingText = TIMING_TEXT;
  readonly id = signal(0);
  readonly state = signal<PanelState<FeatureCatalogEntry>>(IDLE);
  readonly loading = signal(false);
  readonly refreshError = signal<string | null>(null);
  readonly readAt = signal<string | null>(null);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly composerOpen = signal(false);
  readonly studyOnly = signal(false);
  readonly baselinePick = signal<string[]>([]);
  readonly evalProblems = signal<string[]>([]);
  readonly notice = signal<EvaluationOutcome | null>(null);
  draft: EvaluationDraft = emptyEvaluation();
  /** The queueing intent in flight or last refused/failed: its key is reused until the body changes or it succeeds. */
  private intent: EvaluationIntent | null = null;
  revisionSearch = '';
  readonly revisions = signal<PanelState<PagedData<FeatureEvaluableRevision>>>(IDLE);

  readonly reasons = computed(() => timingReasonsOf(this.state().data?.timingReasons));
  readonly lineage = computed(() => lineageOf(this.state().data?.lineage));
  readonly search = computed(() => searchOf(this.state().data?.search));
  readonly novelty = computed(() => noveltyOf(this.state().data?.novelty));
  readonly studyId = computed(() => studyIdOfKey(this.state().data?.summary.featureKey));
  /** The engine's scan state (UX gaps 2026-12-23). */
  readonly notScanned = notScanned;

  /** Why the queue action is not offered (null = it is): permission, a diagnostic, or the catalogue switched off. */
  readonly queueBlocked = computed<string | null>(() => {
    const d = this.state().data;
    if (!this.canManage) return 'Queueing an evaluation needs smx.manage.';
    if (d?.summary.timingClass === 'Diagnostic')
      return 'A diagnostic is never evaluated as a predictor — evaluate its predictor variant.';
    const st = this.statusStore?.status();
    if (st && (!st.platformEnabled || !st.enabled))
      return 'The catalogue is switched off: evaluations are refused.';
    return null;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    const crumbs: RkCrumb[] = [{ label: 'Catalogue', route: [FC_AREA, 'entries'] }];
    const sid = studyIdOfKey(s.featureKey);
    if (sid !== null)
      crumbs.push({ kind: 'Studio study', label: `#${sid}`, route: ['/research-studio', sid] });
    else if (s.kind === 'Symbolic')
      crumbs.push({ label: 'Symbolic features', route: '/ml-models/symbolic-features' });
    crumbs.push({ kind: s.kind, label: s.displayName });
    return crumbs;
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    const sid = studyIdOfKey(s.featureKey);
    return [
      { label: 'Key', value: s.featureKey, mono: true },
      {
        label: 'Kind',
        value: s.kind,
        aside: `version ${s.version}${s.isCurrent ? ', current' : ', superseded'}`,
      },
      { label: 'Scope', value: s.symbol ? `${s.symbol} ${s.timeframe ?? ''}` : 'any symbol' },
      { label: 'Known', value: utcStamp(s.knownAtUtc) },
      {
        label: 'Source',
        value: d.sourceRef,
        mono: true,
        route: d.researchStudyId
          ? ['/research-studio', d.researchStudyId]
          : sid !== null
            ? ['/research-studio', sid]
            : undefined,
        queryParams:
          d.researchStudyId && d.researchStudyRevisionId
            ? { tab: 'history', revision: d.researchStudyRevisionId }
            : undefined,
        aside:
          d.researchStudyRevisionNumber !== null && d.researchStudyRevisionNumber !== undefined
            ? `Studio revision ${d.researchStudyRevisionNumber}`
            : undefined,
      },
      {
        label: 'Definition',
        value: shortSha(d.definitionDigest),
        mono: true,
        hint: d.definitionDigest,
      },
      { label: 'Latest availability', value: availabilityText(d.latestAvailabilityMinutes) },
      {
        label: 'Predictor status',
        value: PREDICTOR_STATUS_TEXT[s.predictorStatus] ?? s.predictorStatus,
        testId: 'fc-e-predictor',
      },
      {
        label: 'Equivalents',
        value: s.equivalentsState
          ? equivalentsText(s)
          : this.novelty().scanned
            ? num(this.novelty().equivalents)
            : equivalentsText(s),
      },
    ];
  });

  readonly evidenceRows = computed<EvidenceRow[]>(() =>
    (this.state().data?.evaluations ?? []).map((e) => {
      const r = evaluationResultOf(e);
      return {
        e,
        pooled: pooledDeltaText(r?.delta ?? null),
        improved: windowsImprovedText(r?.delta ?? null),
      };
    }),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const evs = this.state().data?.evaluations ?? [];
    if (!evs.length) return [];
    const latest = evs[0];
    const latestDone = evs.find((e) => e.status === 'Completed') ?? null;
    const r = latestDone ? evaluationResultOf(latestDone) : null;
    return [
      { label: 'Evaluations', value: num(evs.length), unit: 'on this entry' },
      {
        label: 'Latest verdict',
        value: VERDICT_LABEL[latest.verdict] ?? latest.verdict,
        caption: `evaluation #${latest.id} · ${latest.status}`,
      },
      {
        label: 'Pooled Brier Δ',
        value: r?.delta ? pooledDeltaText({ ...r.delta, ciLow: null, ciHigh: null }) : null,
        caption: latestDone
          ? `latest completed (#${latestDone.id}); lower is better`
          : 'no completed evaluation',
      },
      {
        label: 'Decisions changed',
        value: r ? num(r.decisionsChanged) : null,
        unit: 'decisions',
        caption: latestDone ? `latest completed (#${latestDone.id})` : 'no completed evaluation',
      },
      {
        label: 'Trials charged',
        value: num(evs.reduce((a, e) => a + (Number.isFinite(e.trials) ? e.trials : 0), 0)),
        unit: 'trials',
        caption: 'summed over the evaluations shown',
      },
    ];
  });

  readonly lineageFacts = computed<RkFact[]>(() => {
    const l = this.lineage();
    if (!l) return [];
    return [
      { label: 'Transforms', value: l.transforms.join(' → '), empty: 'none', wide: true },
      { label: 'Calendars', value: l.calendars.join(', '), empty: 'none stated' },
      { label: 'Fitted on', value: l.fittedOn, empty: 'nothing fitted' },
      { label: 'If the source disappears', value: l.sourceLoss },
      {
        label: 'Component versions',
        value: l.versions.map((v) => `${v.key} ${v.value}`).join(' · '),
        empty: 'none recorded',
      },
      { label: 'Caveats', value: l.caveats.join(' · '), empty: 'none stated', wide: true },
      { label: 'Lineage format', value: l.version, mono: true },
    ];
  });

  readonly evidenceFacts = computed<RkFact[]>(() => {
    const ev = this.state().data?.evidence;
    if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return [];
    const o = ev as Record<string, unknown>;
    const facts: RkFact[] = labelledFacts(o['source']).map((f) => ({
      label: `Evidence source — ${f.label.toLowerCase()}`,
      value: f.value,
    }));
    if (Array.isArray(o['evaluations']))
      facts.push({
        label: 'Evaluations cited as evidence',
        value: (o['evaluations'] as unknown[]).length ? valueText(o['evaluations']) : 'none',
      });
    return facts;
  });

  readonly equivalentRows = computed<EquivalentRow[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const key = d.summary.featureKey;
    const items = this.novelty().items;
    const known = (q: FeatureEquivalence) => utcStamp(q.knownAtUtc).replace(' UTC', '');
    const rows: EquivalentRow[] = (d.equivalences ?? []).map((q) => {
      const aIsThis = q.featureKeyA === key;
      const otherKey = aIsThis ? q.featureKeyB : q.featureKeyA;
      const item =
        items.find((i) => i.equivalenceId === q.id) ?? items.find((i) => i.featureKey === otherKey);
      return {
        id: q.id,
        otherKey,
        otherEntryId: aIsThis ? q.entryIdB : q.entryIdA,
        otherName: item?.name ?? null,
        method: q.method === 'Definition' ? 'Identical definition' : 'Same ranking',
        rho: q.method === 'Definition' ? '—' : signed(q.statistic, '', 3),
        inverse: q.inverse,
        renamed: q.renamed,
        market: q.symbol ? `${q.symbol} ${q.timeframe ?? ''}` : 'the definition itself',
        population:
          q.populationFromUtc || q.populationToUtc
            ? `${utcStamp(q.populationFromUtc, false)} – ${utcStamp(q.populationToUtc, false)}`
            : '—',
        rows: q.symbol ? num(q.rows) : '—',
        known: known(q),
      };
    });
    // Novelty items the equivalence rows do not cover (older documents) are still shown.
    for (const i of items)
      if (!rows.some((r) => r.otherKey === i.featureKey))
        rows.push({
          id: i.equivalenceId,
          otherKey: i.featureKey,
          otherEntryId: null,
          otherName: i.name,
          method: i.method === 'Definition' ? 'Identical definition' : 'Same ranking',
          rho: i.method === 'Definition' ? '—' : signed(i.statistic, '', 3),
          inverse: i.inverse,
          renamed: i.renamed,
          market: '—',
          population: i.population,
          rows: num(i.rows),
          known: '—',
        });
    return rows;
  });

  readonly searchFacts = computed<RkFact[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const a = this.search();
    const trials = a
      ? trialsText(a.trials, a.lowerBound, a.unknownReason)
      : trialsText(d.summary.searchTrials);
    return [
      { label: 'Trials', value: trials, testId: 'fc-e-trials' },
      {
        label: 'How counted',
        value: a ? a.how : null,
        aside: a?.backfilled ? 'backfilled' : undefined,
        empty: 'not recorded',
      },
      {
        label: 'Trial family',
        value: a?.trialFamily ?? d.summary.trialFamily,
        mono: true,
        empty: 'none',
      },
      {
        label: 'Search window',
        value: a?.windowFromUtc
          ? `${utcStamp(a.windowFromUtc)} → ${utcStamp(a.windowToUtc)}`
          : null,
        empty: 'not stated',
      },
      {
        label: 'Ledger key',
        value: d.searchProducerKey ?? a?.producerKey ?? null,
        mono: true,
        empty: 'none',
      },
      {
        label: 'Ledger exposure',
        value: d.searchExposureId ? `#${d.searchExposureId}` : null,
        route: d.searchExposureId ? '/research-studio/intelligence/freshness' : undefined,
        empty: 'none recorded',
      },
    ];
  });

  readonly revisionLinks = computed(() => {
    const seen = new Map<string, { key: string; studyId: number; revisionId: number }>();
    for (const e of this.state().data?.evaluations ?? []) {
      const key = `${e.researchStudyId}:${e.researchStudyRevisionId}`;
      if (!seen.has(key))
        seen.set(key, { key, studyId: e.researchStudyId, revisionId: e.researchStudyRevisionId });
    }
    return [...seen.values()];
  });

  readonly hints = computed<string[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const h: string[] = [];
    if (d.summary.timingClass === 'Diagnostic')
      h.push(
        'A diagnostic depends on something observed after the decision: it is never evaluated or used as a predictor.',
      );
    if (d.summary.servingParity === 'Disagreed')
      h.push(
        'Serving disagrees with research: the value a model is served differs from the one it was studied on.',
      );
    const latestDone = d.evaluations.find((e) => e.status === 'Completed');
    if (latestDone?.verdict === 'ForecastOnly')
      h.push(
        'Its latest completed evaluation is forecast only: the forecasts improve, but the trading claim is unresolved.',
      );
    if (!h.length)
      h.push('Equivalents are reported, never merged: this entry keeps its own history.');
    return h.slice(0, 3);
  });

  readonly versionItems = computed<RkTimelineItem[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    return d.versions.map((v) => ({
      id: v.id,
      at: v.knownAtUtc,
      title: `Version ${v.version}`,
      state: timingState(v.timingClass),
      detail: v.id === d.summary.id ? 'this version' : v.isCurrent ? 'current' : 'superseded',
      route: v.id === d.summary.id ? undefined : [FC_AREA, 'entries', v.id],
      routeText: `v${v.version}`,
    }));
  });

  /** The picked revision's facts (a method: the draft is a plain ngModel object). */
  pickedRevision(): FeatureEvaluableRevision | null {
    const id = Number(this.draft.revisionId);
    return (this.revisions().data?.data ?? []).find((r) => r.revisionId === id) ?? null;
  }

  revisionCount(): string {
    const r = this.revisions();
    if (r.status !== 'ready') return '';
    const shown = r.data?.data?.length ?? 0;
    const total = r.data?.pager?.totalItemCount ?? shown;
    return total > shown
      ? `first ${num(shown)} of ${num(total)} shown — narrow the search`
      : `${num(shown)} revisions`;
  }

  confirmSummary(): string {
    const d = this.state().data;
    const r = this.pickedRevision();
    const market = this.draft.symbol.trim()
      ? this.draft.symbol.trim().toUpperCase()
      : (r?.symbol ?? 'the study’s symbol');
    const windows = this.draft.windows ?? 5;
    const baseline = this.baselinePick().length
      ? this.baselinePick().join(', ')
      : 'the study’s first feature set';
    return `Fits 2 variants (without and with ${d?.summary.displayName ?? 'the feature'}) on ${r?.label ?? 'the picked revision'} · ${market} ${r?.timeframe ?? ''} · ${windows} windows · baseline ${baseline}. Charges 2 trials to the research ledger, never loads the holdout.`;
  }

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes().subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  timing$(t: string) {
    return timingState(t);
  }
  predictor$(p: string) {
    return predictorState(p);
  }
  parity$(p: string) {
    return parityState(p);
  }
  status$(s: string) {
    return evaluationStatusState(s);
  }
  verdict$(v: string) {
    return evaluationVerdictState(v);
  }
  availability(m: number | null): string {
    return availabilityText(m);
  }
  isAfter(reason: string): boolean {
    return /after the decision|unknown|latest revision/.test(reason);
  }
  anchorSide(anchor: string): string {
    return (POST_DECISION_ANCHORS as readonly string[]).includes(anchor)
      ? 'after the decision'
      : 'before the decision';
  }
  signedMin(v: number): string {
    return v === 0 ? '0' : signed(v);
  }
  sha(v: string): string {
    return shortSha(v);
  }
  stamp(iso: string | null): string {
    return utcStamp(iso);
  }
  stampNoUtc(iso: string): string {
    return utcStamp(iso).replace(' UTC', '');
  }

  operationalFacts(usage: unknown, parity: unknown, sourceLoss: string): RkFact[] {
    const facts: RkFact[] = [
      ...labelledFacts(usage).map((f) => ({
        label: `Usage — ${f.label.toLowerCase()}`,
        value: f.value,
      })),
      ...labelledFacts(parity).map((f) => ({ label: f.label, value: f.value })),
    ];
    if (!facts.length) facts.push({ label: 'Usage', value: null, empty: 'not recorded' });
    facts.push({ label: 'If the source disappears', value: sourceLoss, wide: true });
    return facts;
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such feature id.' });
      return;
    }
    const had = this.state().status === 'ready';
    if (!quiet || !had) this.state.set(LOADING);
    this.loading.set(true);
    this.api.entry(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The feature could not be read.');
        if (quiet && had && next.status !== 'ready') {
          this.refreshError.set(next.message);
          return;
        }
        this.refreshError.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<FeatureCatalogEntry>(e, 'The feature could not be read.');
        if (quiet && had) {
          this.refreshError.set(next.message);
          return;
        }
        this.state.set(next);
      },
    });
  }

  /** Open the queue form with a fresh draft; the idempotency key belongs to the queueing intent (see `start`). */
  openComposer(): void {
    if (this.queueBlocked()) return;
    this.draft = emptyEvaluation();
    this.baselinePick.set([]);
    this.evalProblems.set([]);
    this.studyOnly.set(this.studyId() !== null);
    this.composerOpen.set(true);
    this.loadRevisions();
  }

  closeComposer(): void {
    this.composerOpen.set(false);
    this.confirming.set(false);
    this.evalProblems.set([]);
  }

  pickChanged(): void {
    this.baselinePick.set([]);
  }

  toggleBaseline(output: string, on: boolean): void {
    const cur = this.baselinePick().filter((o) => o !== output);
    this.baselinePick.set(on ? [...cur, output] : cur);
  }

  loadRevisions(): void {
    this.revisions.set(LOADING);
    this.api
      .revisions({
        studyId: this.studyOnly() ? this.studyId() : null,
        search: this.revisionSearch.trim() || null,
        itemCountPerPage: 200,
      })
      .subscribe({
        next: (r) =>
          this.revisions.set(envelopeState(r, 'The engine refused the revisions.', () => false)),
        error: (e) => this.revisions.set(failureState(e, 'Could not load the Studio revisions.')),
      });
  }

  review(): void {
    this.draft.baseline = this.baselinePick().join(', ');
    const p = evaluationProblems(this.id(), this.draft);
    this.evalProblems.set(p);
    if (!p.length) this.confirming.set(true);
  }

  start(): void {
    if (this.busy()) return;
    const body = evaluationBody(this.id(), this.draft);
    // one key per intent: a double click or a retry of the same pick charges once; an edited pick is a new intent
    this.intent = evaluationIntent(this.intent, body, () =>
      idempotencyKey(evaluationKeyPrefix(this.id())),
    );
    this.busy.set(true);
    this.api.requestEvaluation({ ...body, idempotencyKey: this.intent.key }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        const outcome = evaluationOutcome(r);
        this.notice.set(outcome);
        // a success: the intent is spent, so a deliberate repeat is a new one (a refusal or failure keeps its key)
        if (r?.status) this.intent = null;
        // queued, or refused and stored as Refused: a record exists — the form closes and starts afresh
        if (r?.status || outcome.evaluationId) {
          this.composerOpen.set(false);
          this.draft = emptyEvaluation();
        }
        if (outcome.evaluationId) this.load(true);
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the evaluation.').message,
          refusal: null,
          evaluationId: null,
        });
      },
    });
  }

  /** Labels kept for templates that read the parity words. */
  readonly parityText = PARITY_TEXT;
}
