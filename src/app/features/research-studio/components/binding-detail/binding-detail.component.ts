import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  RkTimelineComponent,
  age,
  num,
  shortSha,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  USAGES,
  replicaSummaryText,
  outputsText,
  parseOutputs,
  pctText,
  pineUsage,
  revisionIntervals,
  stagedRevision,
  usageMeaning,
  writeErrorResult,
  writeResult,
} from '../../model/binding-logic';
import {
  ROLLBACK_LIVE_WORD,
  bindingHistory,
  bindingUtc,
  decisionRevisionText,
  phaseView,
  predecessorText,
  replicaState,
  revisionRef,
  revisionState,
  rollbackPlan,
  scopeOf,
  usageState,
  type PhaseView,
} from '../../model/binding-view';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { readScoreRecord } from '../../model/study-status';
import { rText } from '../../model/studio-format';
import { BindingWatchService } from '../../services/binding-watch.service';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type {
  BindingDecision,
  BindingInspector,
  BindingPhase,
  BindingRevision,
  BindingUsage,
  ResearchBinding,
} from '../../types/deploy.types';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { QualificationRecordComponent } from '../qualification-record/qualification-record.component';
import { QualifyPanelComponent } from '../qualify-panel/qualify-panel.component';
import { ReasonDialogComponent } from '../reason-dialog/reason-dialog.component';

const DECISIONS_PAGE = 50;

/**
 * One model binding (W6), research-kit layout (console redesign 2026-12-22). Reading order: what each phase SERVES now
 * (two phase cards: effective revision → release → trial, since when, bundle, staged switch with replica progress,
 * rollback next to what it rolls back), then the merged Paper + Live history (timeline, or the per-phase tables), model
 * health (inspector: calibration, coverage, outputs, confidence definition), the contract and Pine usage, replicas and
 * the decision records (each row's score record in one fact grid). Qualify and rollback need `studio.release` (rollback
 * of LIVE also the typed word ROLLBACK); edit / archive `studio.bind`. Switches and replica reports arrive as
 * `researchStudioBindingRevision` / `researchStudioReplicaReport` tickles + catch-up reads. A binding never activates a
 * strategy.
 */
@Component({
  selector: 'app-rs-binding-detail',
  providers: [BindingWatchService],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    RkTimelineComponent,
    PanelStateComponent,
    QualificationRecordComponent,
    QualifyPanelComponent,
    ReasonDialogComponent,
    ConfirmDialogComponent,
  ],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .bd {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 8px 16px;
        padding: 12px 14px;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
      }
      .titles {
        flex: 1 1 320px;
        min-width: 0;
      }
      .eyebrow {
        margin: 0 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .title-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
      }
      .title {
        margin: 0;
        font-size: 18px;
        font-weight: 650;
        font-family: var(--font-mono);
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        justify-content: flex-end;
      }
      .watch {
        margin: 4px 0 0;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .phases {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: 12px;
      }
      .since {
        margin: 6px 0 10px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid var(--rk-hairline, var(--border));
      }
      .why {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .seg {
        display: inline-flex;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 999px;
        overflow: hidden;
      }
      .seg button {
        border: 0;
        background: transparent;
        color: var(--text-primary);
        font: inherit;
        font-size: 12px;
        padding: 3px 10px;
        cursor: pointer;
      }
      .seg button[aria-pressed='true'] {
        background: var(--rk-surface-sunken, var(--bg-tertiary));
        font-weight: 600;
      }
      .seg button:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .records {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 12px;
      }
      .records > details {
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        padding: 6px 10px;
      }
      .records summary {
        cursor: pointer;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
        align-items: center;
        font-size: 12.5px;
      }
      .records summary:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .sub {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .h4 {
        margin: 12px 0 6px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .pine {
        position: relative;
      }
      .copy {
        position: absolute;
        top: 6px;
        right: 6px;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 8px 14px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .toolbar .input {
        height: 28px;
        padding: 2px 8px;
      }
      .score {
        margin: 0;
        padding: 12px 14px;
        border-top: 1px solid var(--rk-hairline, var(--border));
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .score h4 {
        margin: 0 0 8px;
        font-size: 12.5px;
      }
      .flags {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 3px;
      }
    `,
  ],
  template: `
    <app-rs-panel-state [state]="state()" emptyText="This binding has no data." (retry)="load()" />
    @if (binding(); as b) {
      <section class="bd" aria-labelledby="rs-bd-title" data-testid="rs-binding-detail">
        <header class="head">
          <div class="titles">
            <p class="eyebrow">
              Model binding · {{ b.symbol }} {{ b.timeframe }} · {{ scope().label }} · version
              {{ b.version }}
            </p>
            <div class="title-row">
              <h2 class="title" id="rs-bd-title">binding:{{ b.alias }}</h2>
              <rk-chip size="sm" [state]="usageChip()" />
              @if (b.isArchived) {
                <rk-chip size="sm" tone="neutral" label="Archived" />
              }
            </div>
            <p class="watch" data-testid="rs-binding-watch">{{ watchText() }}</p>
          </div>
          <div class="actions">
            <app-refresh-button
              variant="outline"
              [refreshing]="state().status === 'loading' || refreshing()"
              (refresh)="refreshAll()"
            />
            @if (canBind()) {
              <button
                type="button"
                class="btn btn-sm"
                [attr.aria-expanded]="editOpen()"
                (click)="editOpen.set(!editOpen())"
                data-testid="rs-binding-change"
              >
                Change…
              </button>
              <button
                type="button"
                class="btn btn-sm"
                [class.btn-danger]="!b.isArchived"
                [disabled]="busy()"
                (click)="confirmKind.set(b.isArchived ? 'restore' : 'archive')"
                data-testid="rs-binding-archive"
              >
                {{ b.isArchived ? 'Restore…' : 'Archive…' }}
              </button>
            }
            <button type="button" class="btn btn-sm btn-ghost" (click)="closed.emit()">
              Close
            </button>
          </div>
        </header>

        @if (notice(); as n) {
          <p
            [class]="'banner banner--' + n.tone"
            [attr.role]="n.tone === 'error' ? 'alert' : 'status'"
            data-testid="rs-binding-notice"
          >
            {{ n.text }}
            <button type="button" class="link" (click)="notice.set(null)" aria-label="Dismiss">
              ×
            </button>
          </p>
        }

        <app-rs-qualify-panel [binding]="b" (qualified)="onQualified()" />

        <!-- What each phase serves now: the answer this record is opened for. -->
        <div class="phases" role="group" aria-label="Effective now, per phase">
          @for (pv of phaseViews(); track pv.phase) {
            <rk-section
              [title]="pv.phase"
              [hint]="
                pv.phase === 'Live'
                  ? 'Live sessions read Live only.'
                  : 'Paper sessions read Paper (else Live).'
              "
              [tone]="pv.abstains ? 'bad' : pv.staged ? 'info' : null"
              [testId]="'rs-binding-phase-' + pv.phase"
            >
              <rk-chip rkToolbar [state]="pv.state" />
              <p class="since">{{ pv.since }}</p>
              @if (pv.effective; as r) {
                <rk-fact-grid [facts]="phaseFacts(r)" [columns]="2" />
              }
              @if (pv.staged; as st) {
                <div
                  class="banner banner--info mt"
                  role="status"
                  aria-live="polite"
                  data-testid="rs-binding-staged"
                >
                  <strong
                    >{{ revisionRef(st) }} (release #{{ st.releaseId }}) is staged on
                    {{ st.phase }}.</strong
                  >
                  {{ pv.wait?.text }}
                  @if (pv.wait; as w) {
                    @if (w.expected) {
                      <span> ({{ w.loaded }} of {{ w.expected }} loaded.)</span>
                    }
                  }
                  @if (st.stageDeadlineUtc) {
                    Deadline {{ utc(st.stageDeadlineUtc) }}: past it the switch fails and the
                    previous revision stays effective.
                  }
                </div>
              }
              <div class="foot">
                @if (canRelease()) {
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    [disabled]="!pv.effective"
                    (click)="openRollback(pv.phase)"
                    [attr.data-testid]="'rs-rollback-' + pv.phase.toLowerCase()"
                  >
                    Roll back {{ pv.phase }}…
                  </button>
                  @if (!pv.effective) {
                    <span class="why">Nothing effective to roll back.</span>
                  }
                } @else {
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled
                    [attr.aria-describedby]="'rs-bd-norel-' + pv.phase"
                    [attr.data-testid]="'rs-rollback-' + pv.phase.toLowerCase() + '-locked'"
                  >
                    Roll back {{ pv.phase }}…
                  </button>
                  <span class="why" [id]="'rs-bd-norel-' + pv.phase"
                    >Needs <code>studio.release</code>.</span
                  >
                }
                <span class="why">{{ pv.revisions }} {{ pv.phase }} revision(s) recorded.</span>
              </div>
            </rk-section>
          }
        </div>

        @if (editOpen() && canBind()) {
          <rk-section
            title="Change the binding"
            hint="Usage, threshold, outputs or description. A change makes the model-reading evidence of every bound strategy stale."
            testId="rs-binding-edit"
          >
            <div class="row">
              <label class="field">
                Usage
                <select
                  class="input"
                  [ngModel]="editUsage()"
                  (ngModelChange)="editUsage.set($event)"
                  data-testid="rs-binding-edit-usage"
                >
                  @for (u of usages; track u) {
                    <option [value]="u">{{ u }}</option>
                  }
                </select>
              </label>
              <label class="field">
                Decision threshold (p, 0–1)
                <input
                  class="input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  [ngModel]="editThreshold()"
                  (ngModelChange)="editThreshold.set($event)"
                />
              </label>
              <label class="field field--grow">
                Description
                <input
                  class="input"
                  maxlength="2000"
                  [ngModel]="editDescription()"
                  (ngModelChange)="editDescription.set($event)"
                />
              </label>
            </div>
            <label class="field mt">
              Outputs (one per line: name = probability | raw)
              <textarea
                class="input mono"
                rows="3"
                [ngModel]="editOutputs()"
                (ngModelChange)="editOutputs.set($event)"
              ></textarea>
            </label>
            <p class="muted small">{{ usageMeaning(editUsage()) }}</p>
            @for (p of editProblems(); track p) {
              <p class="banner banner--error" role="alert">{{ p }}</p>
            }
            <div class="row mt">
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="editProblems().length > 0 || busy()"
                (click)="confirmKind.set('edit')"
                data-testid="rs-binding-save"
              >
                Save changes…
              </button>
              <button type="button" class="btn btn-sm" (click)="editOpen.set(false)">Cancel</button>
            </div>
          </rk-section>
        }

        <rk-section
          title="History"
          [count]="b.revisions.length"
          countNoun="revisions"
          hint="Every revision of both phases, newest first: qualified, staged, switched, superseded or rolled back."
          testId="rs-binding-history"
        >
          <div rkToolbar class="seg" role="group" aria-label="History view">
            <button
              type="button"
              [attr.aria-pressed]="historyView() === 'timeline'"
              (click)="historyView.set('timeline')"
              data-testid="rs-binding-history-timeline"
            >
              Timeline
            </button>
            <button
              type="button"
              [attr.aria-pressed]="historyView() === 'table'"
              (click)="historyView.set('table')"
              data-testid="rs-binding-history-table"
            >
              Table
            </button>
          </div>
          @if (historyView() === 'timeline') {
            <rk-timeline
              [items]="history()"
              emptyText="No revision yet: nothing has qualified into this binding."
            />
          } @else {
            @for (ph of phases; track ph) {
              @let list = intervals()[ph];
              <h4 class="h4">{{ ph }}</h4>
              @if (list.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  [attr.aria-label]="ph + ' revisions table (scrolls sideways)'"
                >
                  <table class="rk-table" [attr.data-testid]="'rs-binding-revisions-' + ph">
                    <caption class="sr-only">
                      {{
                        ph
                      }}
                      revisions of binding
                      {{
                        b.alias
                      }}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Revision</th>
                        <th scope="col">Kind</th>
                        <th scope="col">Status</th>
                        <th scope="col">Release / trial</th>
                        <th scope="col">Effective from (UTC)</th>
                        <th scope="col">Effective to (UTC)</th>
                        <th scope="col">Switched at (UTC)</th>
                        <th scope="col">Predecessor</th>
                        <th scope="col">Bundle</th>
                        <th scope="col">Runtime contract</th>
                        <th scope="col">By (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (i of list; track i.revision.id) {
                        @let r = i.revision;
                        <tr [class.rk-row-active]="i.current">
                          <th scope="row">{{ revisionRef(r) }}</th>
                          <td>{{ r.kind }}</td>
                          <td>
                            <rk-chip size="sm" [state]="revState(r.status)" />
                          </td>
                          <td>
                            @if (r.studyId) {
                              <a
                                [routerLink]="['/research-studio', r.studyId]"
                                [queryParams]="
                                  r.runId
                                    ? { run: r.runId, trial: r.trialId }
                                    : { trial: r.trialId }
                                "
                                [attr.data-testid]="'rs-binding-rev-study-' + r.id"
                                >#{{ r.releaseId }} / #{{ r.trialId }}</a
                              >
                              <span class="muted small">
                                · study #{{ r.studyId
                                }}{{ r.studyRevisionNumber ? ' rev ' + r.studyRevisionNumber : ''
                                }}{{ r.runId ? ' · run #' + r.runId : '' }}</span
                              >
                            } @else {
                              #{{ r.releaseId }} / #{{ r.trialId }}
                            }
                          </td>
                          <td>
                            {{
                              r.effectiveFromUtc
                                ? utc(r.effectiveFromUtc)
                                : i.neverEffective
                                  ? 'never effective'
                                  : '—'
                            }}
                          </td>
                          <td>
                            {{ r.effectiveToUtc ? utc(r.effectiveToUtc) : i.current ? 'now' : '—' }}
                          </td>
                          <td>{{ utc(r.resolvedAtUtc) }}</td>
                          <td>{{ predecessor(b, r) }}</td>
                          <td class="mono" [title]="r.bundleHash">{{ sha(r.bundleHash) }}</td>
                          <td class="mono small">{{ r.runtimeContract }}</td>
                          <td class="small">{{ r.createdBy }} · {{ utc(r.createdAtUtc) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="muted small">
                  No {{ ph }} revision: nothing has qualified for {{ ph }} yet{{
                    b.usage === 'Required' ? ' — Required reads abstain' : ''
                  }}.
                </p>
              }
            }
          }

          @if (b.revisions.length) {
            <div class="records" aria-label="Revision records">
              <h4 class="h4">Qualification and replica records</h4>
              @for (r of revisionsNewest(); track r.id) {
                <details [attr.data-testid]="'rs-binding-record-' + r.id">
                  <summary>
                    <strong>{{ r.phase }} {{ revisionRef(r) }}</strong>
                    <rk-chip size="sm" [state]="revState(r.status)" />
                    <span class="sub"
                      >{{ r.kind }} · release #{{ r.releaseId }} ·
                      {{ r.reason ?? 'no reason recorded' }}
                      @if (r.replicas.length) {
                        · {{ r.replicas.length }} replica report(s)
                      }
                    </span>
                  </summary>
                  <app-rs-qualification-record [record]="r.qualification" />
                  <p class="small" [attr.data-testid]="'rs-replica-summary-' + r.id">
                    {{ replicaSummaryText(r.replicaSummary) }}
                  </p>
                  @if (r.replicaSummary?.reports?.length) {
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Replica reports of ' + revisionRef(r)"
                    >
                      <table class="rk-table">
                        <caption class="sr-only">
                          Replica reports recorded for
                          {{
                            revisionRef(r)
                          }}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Process</th>
                            <th scope="col">State</th>
                            <th scope="col">Bundle</th>
                            <th scope="col" class="num">Load (ms)</th>
                            <th
                              scope="col"
                              class="num"
                              title="Largest difference on the known vectors (probability units)"
                            >
                              Max vector Δ (p)
                            </th>
                            <th scope="col">Error</th>
                            <th scope="col">Reported (UTC)</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (x of r.replicaSummary!.reports; track x.processKey) {
                            <tr>
                              <th scope="row">{{ x.role }} · {{ x.hostName }}</th>
                              <td><rk-chip size="sm" [state]="repState(x.state)" /></td>
                              <td>
                                <code>{{ sha(x.loadedBundleHash) }}</code>
                              </td>
                              <td class="num">{{ fmt(x.loadMilliseconds, 0) }}</td>
                              <td class="num">{{ fmtSmall(x.maxVectorDifference) }}</td>
                              <td>{{ x.error ?? '—' }}</td>
                              <td>{{ utc(x.reportedAtUtc) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                  @if (r.replicas.length) {
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Replicas of ' + revisionRef(r)"
                    >
                      <table class="rk-table">
                        <caption class="sr-only">
                          Replicas of
                          {{
                            revisionRef(r)
                          }}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Process</th>
                            <th scope="col">State</th>
                            <th scope="col">Loaded bundle</th>
                            <th scope="col" class="num">Load (ms)</th>
                            <th scope="col">Last seen</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (x of r.replicas; track x.processKey) {
                            <tr>
                              <th scope="row">{{ x.role }} · {{ x.hostName }}</th>
                              <td><rk-chip size="sm" [state]="repState(x.state)" /></td>
                              <td class="mono">{{ sha(x.loadedBundleHash) }}</td>
                              <td class="num">{{ fmt(x.loadMilliseconds, 0) }}</td>
                              <td [title]="utc(x.lastSeenAtUtc)">{{ ago(x.lastSeenAtUtc) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                </details>
              }
            </div>
          }
        </rk-section>

        <rk-section
          title="Model health"
          hint="ECE = expected calibration error and Brier = mean squared error of p; both 0–1, lower is better. Coverage = share of decisions that got a score."
          testId="rs-binding-health"
        >
          <app-refresh-button
            rkToolbar
            variant="outline"
            label="Refresh health"
            [refreshing]="inspectorState().status === 'loading'"
            (refresh)="loadInspector()"
          />
          <app-rs-panel-state [state]="inspectorState()" (retry)="loadInspector()" />
          @if (inspector(); as ins) {
            <rk-kpi-strip
              [kpis]="healthKpis()"
              [asOf]="inspectorAt()"
              source="read from the binding inspector"
              label="Model health"
            />
            <div class="mt" data-testid="rs-binding-inspector">
              <rk-fact-grid [facts]="inspectorFacts()" [columns]="3" />
            </div>
            <h4 class="h4">Outputs</h4>
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Outputs table">
              <table class="rk-table">
                <caption class="sr-only">
                  Outputs of binding
                  {{
                    b.alias
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Output</th>
                    <th scope="col">Source</th>
                    <th scope="col">Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of inspectorOutputs(); track o.name) {
                    <tr>
                      <th scope="row">
                        <code>{{ o.name }}</code>
                      </th>
                      <td>{{ o.source }}</td>
                      <td>{{ o.meaning || 'no meaning sent by the engine' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <h4 class="h4"><code>lascodia.ml.confidence</code></h4>
            <p class="small" data-testid="rs-binding-confidence">{{ ins.confidenceDefinition }}</p>
            <h4 class="h4">Availability rule</h4>
            <p class="small">{{ ins.availabilityRule }}</p>
          }
        </rk-section>

        <rk-section
          title="Contract and Pine usage"
          hint="Fixed by the trial the binding was created from; every revision must match it."
          testId="rs-binding-contract-section"
        >
          <div data-testid="rs-binding-contract">
            <rk-fact-grid [facts]="contractFacts()" [columns]="3" />
          </div>
          <h4 class="h4">Pine usage</h4>
          <div class="pine">
            <pre class="usage" data-testid="rs-binding-pine">{{ pine().join('\\n') }}</pre>
            <button type="button" class="btn btn-sm copy" (click)="copyPine()">
              {{ copied() ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <p class="muted small">
            Aliases are string literals (computed names do not compile). Each decision reads the
            revision effective at its decision time; a paper session reads Paper (else Live), a live
            session Live only.
          </p>
        </rk-section>

        <rk-section
          title="Replicas"
          [count]="b.replicas.length"
          countNoun="replicas"
          hint="Every process that serves scores loads a staged bundle, checks its hash and known vectors, then reports; the switch waits for every expected replica alive within the stale window."
          [flush]="b.replicas.length > 0"
          testId="rs-binding-replicas"
        >
          @if (b.replicas.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Replicas table">
              <table class="rk-table" data-testid="rs-replicas">
                <caption class="sr-only">
                  Replicas of binding
                  {{
                    b.alias
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Process</th>
                    <th scope="col">Role</th>
                    <th scope="col">Host</th>
                    <th scope="col">State</th>
                    <th scope="col">Loaded bundle</th>
                    <th scope="col" class="num">Load (ms)</th>
                    <th scope="col">Error</th>
                    <th scope="col">Reported (UTC)</th>
                    <th scope="col">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of b.replicas; track r.processKey) {
                    <tr>
                      <td class="mono small">{{ r.processKey }}</td>
                      <td>{{ r.role }}</td>
                      <td>{{ r.hostName }}</td>
                      <td><rk-chip size="sm" [state]="repState(r.state)" /></td>
                      <td class="mono">{{ sha(r.loadedBundleHash) }}</td>
                      <td class="num">{{ fmt(r.loadMilliseconds, 0) }}</td>
                      <td class="small">{{ r.error ?? '' }}</td>
                      <td>{{ utc(r.reportedAtUtc) }}</td>
                      <td [title]="utc(r.lastSeenAtUtc)">{{ ago(r.lastSeenAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small" data-testid="rs-binding-no-replicas">
              No replica report for this binding yet.
            </p>
          }
        </rk-section>

        <rk-section
          title="Decision records"
          [count]="decisions().length ? rangeText() : null"
          countNoun="decisions on this page"
          hint="Each decision a bound strategy took on a tradable bar, with the revision it read and the engine's score quality flags. Open a row's record for its feed, timings, training and digests."
          [flush]="decisions().length > 0"
          testId="rs-binding-decisions-section"
        >
          <div rkToolbar class="toolbar">
            <label class="field">
              <span class="sr-only">Strategy id</span>
              <input
                class="input"
                inputmode="numeric"
                style="width: 9em"
                placeholder="Strategy id"
                aria-label="Strategy id filter for decisions"
                list="rs-bd-strategies"
                [ngModel]="decisionStrategy()"
                (ngModelChange)="decisionStrategy.set($event)"
                (keydown.enter)="loadDecisions(0)"
              />
            </label>
            <datalist id="rs-bd-strategies">
              @for (s of decisionStrategies(); track s) {
                <option [value]="s"></option>
              }
            </datalist>
            <button type="button" class="btn btn-sm" (click)="loadDecisions(0)">Apply</button>
            <app-refresh-button
              variant="outline"
              [refreshing]="decisionState().status === 'loading'"
              (refresh)="loadDecisions(decisionSkip())"
            />
          </div>
          <app-rs-panel-state
            [state]="decisionState()"
            emptyText="No decision recorded for this binding (no bound strategy has taken a tradable bar yet)."
            (retry)="loadDecisions(decisionSkip())"
          />
          @if (decisions().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Decision records table (scrolls sideways)"
            >
              <table class="rk-table" data-testid="rs-binding-decisions">
                <caption class="sr-only">
                  Decision records with score quality
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Decision (UTC)</th>
                    <th scope="col">Strategy · mode</th>
                    <th scope="col">Revision / release</th>
                    <th scope="col" class="num">p calibrated</th>
                    <th scope="col" class="num">p raw</th>
                    <th scope="col">Quality</th>
                    <th scope="col">Required</th>
                    <th scope="col" class="num">Entries attempted / refused</th>
                    <th scope="col">Missing / refusal</th>
                    <th scope="col">Record</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of decisions(); track d.id) {
                    @let q = d.score ? readRecord(d) : null;
                    <tr [class.rk-row-active]="selectedDecisionId() === d.id">
                      <td>{{ utc(d.decisionTimeUtc) }}</td>
                      <td>
                        <a [routerLink]="['/strategies', d.strategyId]">#{{ d.strategyId }}</a> ·
                        {{ d.mode }}
                      </td>
                      <td>
                        {{ decisionRevision(b, d) }} /
                        @if (d.releaseId && d.studyId) {
                          <a
                            [routerLink]="['/research-studio', d.studyId]"
                            [queryParams]="d.runId ? { run: d.runId } : {}"
                            [attr.data-testid]="'rs-binding-decision-study-' + d.id"
                            >#{{ d.releaseId }}</a
                          >
                        } @else {
                          {{ d.releaseId ? '#' + d.releaseId : '—' }}
                        }
                      </td>
                      <td class="num">{{ fmt(d.calibrated, 4) }}</td>
                      <td class="num">{{ fmt(d.raw, 4) }}</td>
                      <td>
                        @if (q) {
                          <span class="flags">
                            <rk-chip
                              size="sm"
                              [state]="qualityChip(q.state, q.label, q.detail)"
                              data-testid="rs-score-quality"
                            />
                            @for (f of q.flags; track f) {
                              <rk-chip size="sm" kind="fact" [label]="f" />
                            }
                          </span>
                        } @else {
                          —
                        }
                      </td>
                      <td>{{ d.required ? 'yes' : 'no' }}</td>
                      <td class="num">{{ d.entriesAttempted }} / {{ d.entriesRefused }}</td>
                      <td class="small">
                        {{ d.missingReason ?? ''
                        }}{{ d.missingReason && d.refusalReason ? ' · ' : ''
                        }}{{ d.refusalReason ?? '' }}
                      </td>
                      <td>
                        @if (d.score) {
                          <button
                            type="button"
                            class="link"
                            [attr.aria-expanded]="selectedDecisionId() === d.id"
                            (click)="toggleDecision(d.id)"
                          >
                            {{ selectedDecisionId() === d.id ? 'Hide' : 'Record' }}
                          </button>
                        } @else {
                          <span class="sub">no score record</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (selectedDecision(); as sd) {
              <div class="score" data-testid="rs-score-record">
                <h4>
                  Score record of the decision at {{ utc(sd.decisionTimeUtc) }} (strategy #{{
                    sd.strategyId
                  }})
                </h4>
                <rk-fact-grid [facts]="scoreFacts(sd)" [columns]="3" />
              </div>
            }
            <div class="pager" data-testid="rs-binding-decisions-pager">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="decisionSkip() === 0"
                (click)="loadDecisions(decisionSkip() - pageSize)"
              >
                ‹ Newer
              </button>
              <span
                >{{ rangeText() }} · {{ pageSize }} a page · read
                {{ utc(decisionsAt() ?? null) }}</span
              >
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="decisions().length < pageSize"
                (click)="loadDecisions(decisionSkip() + pageSize)"
              >
                Older ›
              </button>
            </div>
          }
        </rk-section>
      </section>

      <app-rs-reason-dialog
        [open]="rollbackPhase() !== null"
        [title]="'Roll back ' + (rollbackPhase() ?? '') + ' of binding:' + b.alias + '?'"
        [message]="
          rollbackPhase() === 'Live'
            ? 'This changes what every LIVE strategy reading the alias receives, immediately.'
            : 'This changes what paper sessions reading the alias receive, immediately.'
        "
        [confirmLabel]="'Roll back ' + (rollbackPhase() ?? '')"
        tone="danger"
        initialFocus="cancel"
        [word]="rollbackPhase() === 'Live' ? rollbackWord : null"
        [busy]="busy()"
        [error]="rollbackError()"
        (confirmed)="rollback($event)"
        (cancelled)="rollbackPhase.set(null)"
      >
        @if (rollbackPlanNow(); as plan) {
          <dl class="kv small" data-testid="rs-rollback-plan">
            <dt>What changes</dt>
            <dd>
              <ul class="list">
                @for (c of plan.changes; track $index) {
                  <li>{{ c }}</li>
                }
              </ul>
            </dd>
            <dt>What does not change</dt>
            <dd>
              <ul class="list">
                @for (c of plan.unchanged; track $index) {
                  <li>{{ c }}</li>
                }
              </ul>
            </dd>
            <dt>Undo</dt>
            <dd>{{ plan.undo }}</dd>
          </dl>
        }
      </app-rs-reason-dialog>
      <app-confirm-dialog
        [open]="confirmKind() !== null"
        [title]="confirmTitle()"
        [message]="confirmMessage()"
        [confirmLabel]="
          confirmKind() === 'archive'
            ? 'Archive binding'
            : confirmKind() === 'restore'
              ? 'Restore binding'
              : 'Save changes'
        "
        [confirmVariant]="confirmKind() === 'archive' ? 'destructive' : 'primary'"
        [loading]="busy()"
        (confirm)="applyConfirmed()"
        (cancelled)="confirmKind.set(null)"
      />
    }
  `,
})
export class BindingDetailComponent {
  private readonly api = inject(StudioDeployApiService);
  private readonly auth = inject(AuthService);

  readonly bindingId = input.required<number>();
  readonly closed = output<void>();
  /** The binding changed (edited, archived, qualified, rolled back): the list refreshes. */
  readonly changed = output<void>();

  readonly usages = USAGES;
  readonly phases = ['Paper', 'Live'] as const;
  readonly pageSize = DECISIONS_PAGE;
  readonly rollbackWord = ROLLBACK_LIVE_WORD;
  readonly usageMeaning = usageMeaning;
  readonly revisionRef = revisionRef;
  readonly revState = revisionState;
  readonly repState = replicaState;
  readonly predecessor = predecessorText;
  readonly decisionRevision = decisionRevisionText;
  readonly replicaSummaryText = replicaSummaryText;
  readonly utc = (v: string | null | undefined) => bindingUtc(v);
  readonly sha = (h: string | null | undefined) => (h ? shortSha(h) : '—');
  readonly fmt = (v: number | null | undefined, d?: number) => num(v, d);
  readonly fmtSmall = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? '—' : v === 0 ? '0' : v.toExponential(2);
  readonly ago = (v: string | null | undefined) => age(v);

  readonly state = signal<PanelState<ResearchBinding>>(IDLE);
  readonly binding = computed(() => this.state().data);
  readonly refreshing = signal(false);
  readonly inspectorState = signal<PanelState<BindingInspector>>(IDLE);
  readonly inspector = computed(() => this.inspectorState().data);
  readonly inspectorAt = signal<string | undefined>(undefined);
  readonly decisionState = signal<PanelState<BindingDecision[]>>(IDLE);
  readonly decisions = computed(() => this.decisionState().data ?? []);
  readonly decisionsAt = signal<string | undefined>(undefined);
  readonly decisionSkip = signal(0);
  readonly decisionStrategy = signal('');
  readonly selectedDecisionId = signal<number | null>(null);
  readonly selectedDecision = computed(
    () => this.decisions().find((d) => d.id === this.selectedDecisionId()) ?? null,
  );
  readonly decisionStrategies = computed(() =>
    [...new Set(this.decisions().map((d) => d.strategyId))].sort((a, b) => a - b),
  );
  readonly rangeText = computed(() =>
    this.decisions().length
      ? `${this.decisionSkip() + 1}–${this.decisionSkip() + this.decisions().length}`
      : 'none',
  );
  readonly notice = signal<{ tone: 'ok' | 'error' | 'warn' | 'info'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly copied = signal(false);
  readonly historyView = signal<'timeline' | 'table'>('timeline');

  readonly canBind = computed(() => this.auth.hasPermission('studio.bind'));
  readonly canRelease = computed(() => this.auth.hasPermission('studio.release'));

  readonly editOpen = signal(false);
  readonly editUsage = signal<BindingUsage>('Optional');
  readonly editThreshold = signal<number | string>('');
  readonly editDescription = signal('');
  readonly editOutputs = signal('');
  readonly editProblems = computed(() => {
    const p: string[] = [];
    const out = parseOutputs(this.editOutputs());
    if (out.problem) p.push(out.problem);
    const t = Number(this.editThreshold());
    if (String(this.editThreshold()).trim() !== '' && (!Number.isFinite(t) || t < 0 || t > 1))
      p.push('Decision threshold must be between 0 and 1.');
    return p;
  });
  readonly confirmKind = signal<'edit' | 'archive' | 'restore' | null>(null);

  readonly rollbackPhase = signal<BindingPhase | null>(null);
  readonly rollbackError = signal<string | null>(null);
  readonly rollbackPlanNow = computed(() => {
    const b = this.binding();
    const ph = this.rollbackPhase();
    return b && ph ? rollbackPlan(b, ph) : null;
  });

  readonly scope = computed(() => scopeOf(this.binding() ?? { strategyId: null }));
  readonly usageChip = computed<RkState>(() => usageState(this.binding()?.usage));
  readonly phaseViews = computed<PhaseView[]>(() => {
    const b = this.binding();
    return b ? [phaseView(b, 'Paper'), phaseView(b, 'Live')] : [];
  });
  readonly history = computed(() => {
    const b = this.binding();
    return b ? bindingHistory(b) : [];
  });
  readonly revisionsNewest = computed(() =>
    [...(this.binding()?.revisions ?? [])].sort((a, b) => b.id - a.id),
  );
  readonly pine = computed(() => {
    const b = this.binding();
    return b ? pineUsage(b) : [];
  });
  readonly contractFacts = computed<RkFact[]>(() => {
    const b = this.binding();
    if (!b) return [];
    const outputs = Object.entries(b.outputs ?? {});
    const scope = scopeOf(b);
    return [
      { label: 'Market', value: `${b.symbol} ${b.timeframe}` },
      { label: 'Target key', value: b.targetKey, mono: true },
      {
        label: 'Scope',
        value: scope.label,
        route: scope.route ?? undefined,
        aside: b.strategyId ? 'wins over an organisation binding of the same alias' : undefined,
      },
      { label: 'Usage', value: b.usage, aside: usageMeaning(b.usage) },
      {
        label: 'Decision threshold',
        value: `p ≥ ${num(b.decisionThreshold)}`,
        hint: 'The binding’s decision threshold on the calibrated probability (0–1).',
      },
      {
        label: 'Outputs',
        value: outputs.length
          ? outputs.map(([k, v]) => `${k} → ${v}`).join(', ')
          : 'probability (default), raw',
        mono: outputs.length > 0,
      },
      { label: 'Pine alias', value: b.pineAlias, mono: true },
      {
        label: 'Created',
        value: bindingUtc(b.createdAtUtc),
        aside: `by ${b.createdBy} · version ${b.version}`,
      },
      ...(b.description ? [{ label: 'Description', value: b.description, wide: true }] : []),
    ];
  });
  readonly healthKpis = computed<RkKpi[]>(() => {
    const ins = this.inspector();
    if (!ins) return [];
    const cov = ins.coverage ?? {};
    return [
      {
        label: 'ECE, calibration window',
        value: num(ins.calibrationWindowEce, 4),
        caption:
          ins.calibrationRows != null ? `over ${num(ins.calibrationRows)} rows` : 'rows not sent',
      },
      {
        label: 'Brier, calibration window',
        value: num(ins.calibrationWindowBrier, 4),
        caption: '0–1, lower is better',
      },
      {
        label: 'Live ECE',
        value: num(ins.liveEce, 4),
        caption: `over ${num(ins.liveResolved)} resolved decisions`,
      },
      {
        label: 'Coverage, Paper',
        value: 'Paper' in cov ? pctText(cov['Paper']) : 'no decisions',
        caption: 'share of decisions scored',
      },
      {
        label: 'Coverage, Live',
        value: 'Live' in cov ? pctText(cov['Live']) : 'no decisions',
        caption: 'share of decisions scored',
      },
    ];
  });
  readonly inspectorFacts = computed<RkFact[]>(() => {
    const ins = this.inspector();
    if (!ins) return [];
    const eff = (r: BindingRevision | null) =>
      r
        ? `${revisionRef(r)} · release #${r.releaseId} since ${bindingUtc(r.effectiveFromUtc)}`
        : 'nothing';
    return [
      { label: 'Estimator', value: ins.estimator },
      { label: 'Calibration', value: ins.calibration },
      {
        label: 'Decision threshold',
        value: `p ≥ ${num(ins.decisionThreshold)}`,
      },
      { label: 'Usage', value: ins.usage, aside: ins.usageMeaning },
      { label: 'Effective on Paper', value: eff(ins.effectivePaper) },
      { label: 'Effective on Live', value: eff(ins.effectiveLive) },
      ...Object.entries(ins.coverage ?? {})
        .filter(([k]) => k !== 'Paper' && k !== 'Live')
        .map(([k, v]) => ({ label: `Coverage, ${k}`, value: pctText(v) })),
    ];
  });
  readonly inspectorOutputs = computed(() => {
    const ins = this.inspector();
    if (!ins) return [];
    return Object.entries(ins.outputs).map(([name, source]) => ({
      name,
      source,
      meaning: ins.outputMeanings[name] ?? '',
    }));
  });
  readonly intervals = computed(() => revisionIntervals(this.binding()?.revisions ?? []));
  readonly staged = computed(() => {
    const b = this.binding();
    return b ? stagedRevision(b) : null;
  });

  readonly watch = inject(BindingWatchService);
  /** The live / polling sentence (text first, no padding: the e2e reads it with ^Live). */
  readonly watchText = computed(() =>
    this.watch.mode() === 'live'
      ? 'Live: switches and replica reports update this view as they happen.'
      : 'Live updates unavailable: checking periodically until they are back.',
  );

  constructor() {
    effect(() => {
      this.bindingId();
      untracked(() => {
        this.decisionSkip.set(0);
        this.selectedDecisionId.set(null);
        this.load();
        this.loadInspector();
        this.loadDecisions(0);
      });
    });
    // W11c: a binding-revision / replica-report push for this binding tickles a catch-up read; a safety read runs
    // (W7 schedule) only while a revision is staged.
    effect(() => {
      const id = this.bindingId();
      untracked(() =>
        this.watch.start({
          accept: (t) => t.bindingId === id,
          onTickle: () => this.load(true),
          needsSafetyPoll: () => !!this.staged(),
        }),
      );
    });
    effect(() => {
      this.staged();
      untracked(() => this.watch.schedule());
    });
  }

  phaseFacts(r: BindingRevision): RkFact[] {
    return [
      { label: 'Revision', value: revisionRef(r), aside: r.kind },
      {
        label: 'Release / trial',
        value: `#${r.releaseId} / #${r.trialId}`,
        // Engine 2026-12-23: the release's study and fitting run, so the ids open the research behind them.
        ...(r.studyId
          ? {
              route: ['/research-studio', r.studyId],
              queryParams: r.runId ? { run: r.runId, trial: r.trialId } : { trial: r.trialId },
              aside: `study #${r.studyId}${r.studyRevisionNumber ? ` rev ${r.studyRevisionNumber}` : ''}${r.runId ? ` · run #${r.runId}` : ''}`,
            }
          : {}),
      },
      { label: 'Bundle', value: shortSha(r.bundleHash), mono: true, hint: r.bundleHash },
      { label: 'Runtime contract', value: r.runtimeContract, mono: true },
      {
        label: 'Qualified',
        value: bindingUtc(r.createdAtUtc),
        aside: `by ${r.createdBy}${r.reason ? ` · “${r.reason}”` : ''}`,
        wide: true,
      },
    ];
  }

  qualityChip(state: string, label: string, detail: string): RkState {
    return {
      tone: state === 'scored' ? 'ok' : state === 'pending' ? 'info' : 'warn',
      label,
      hint: detail,
    };
  }

  scoreFacts(d: BindingDecision): RkFact[] {
    const sc = d.score;
    if (!sc) return [];
    const q = readScoreRecord(sc);
    return [
      { label: 'Quality', value: null, state: this.qualityChip(q.state, q.label, q.detail) },
      { label: 'Feed', value: sc.feedKey, mono: true },
      {
        label: 'Features available',
        value: bindingUtc(sc.featureAvailableAtUtc),
        aside: sc.featuresAvailable != null ? `${sc.featuresAvailable} finite` : 'count not sent',
      },
      { label: 'Score computed', value: bindingUtc(sc.computedAtUtc) },
      { label: 'Score available', value: bindingUtc(sc.scoreAvailableAtUtc) },
      { label: 'Expires', value: bindingUtc(sc.expiresAtUtc) },
      {
        label: 'Inference',
        value: num(sc.inferenceMilliseconds, 1),
        unit: 'ms',
        aside:
          sc.inferenceDelayMilliseconds != null
            ? `delay ${num(sc.inferenceDelayMilliseconds)} ms`
            : 'delay not sent',
      },
      {
        label: 'Training',
        value: sc.trainingRef,
        aside: `cutoff ${bindingUtc(sc.trainingCutoffUtc, false)} · labels ${bindingUtc(sc.labelCutoffUtc, false)}`,
      },
      { label: 'Source / phase', value: `${sc.source} / ${sc.phase}` },
      { label: 'Release', value: `#${sc.releaseId}` },
      { label: 'Abstain reason', value: sc.abstainReason, empty: 'none' },
      {
        label: 'Outcome',
        value: sc.label ?? 'unresolved',
        aside: sc.netR !== null ? rText(sc.netR) : undefined,
      },
      { label: 'Recorded', value: bindingUtc(d.recordedAtUtc) },
      {
        label: 'Feature manifest digest',
        value: shortSha(sc.featureManifestDigest),
        mono: true,
        hint: sc.featureManifestDigest ?? undefined,
      },
      {
        label: 'Model digest',
        value: shortSha(sc.modelDigest),
        mono: true,
        hint: sc.modelDigest ?? undefined,
      },
      {
        label: 'Calibrator digest',
        value: shortSha(sc.calibratorDigest),
        mono: true,
        hint: sc.calibratorDigest ?? undefined,
      },
    ];
  }

  toggleDecision(id: number): void {
    this.selectedDecisionId.set(this.selectedDecisionId() === id ? null : id);
  }

  refreshAll(): void {
    this.load(!!this.binding());
    this.loadInspector();
    this.loadDecisions(this.decisionSkip());
  }

  copyPine(): void {
    const text = this.pine().join('\n');
    void navigator.clipboard?.writeText(text).then(
      () => {
        this.copied.set(true);
        setTimeout(() => this.copied.set(false), 1500);
      },
      () => undefined,
    );
  }

  load(quiet = false): void {
    const id = this.bindingId();
    const wasStaged = this.staged();
    if (!quiet) this.state.set(LOADING);
    else this.refreshing.set(true);
    this.api.binding(id).subscribe({
      next: (r) => {
        this.refreshing.set(false);
        const s = envelopeState(r, 'The binding could not be read.');
        if (quiet && s.status !== 'ready') return; // a failed poll keeps the last answer
        this.state.set(s);
        if (s.data) {
          this.resetEdit(s.data);
          if (wasStaged && !stagedRevision(s.data)) {
            const resolved = s.data.revisions.find((x) => x.id === wasStaged.id);
            this.notice.set(
              resolved?.status === 'Active'
                ? {
                    tone: 'ok',
                    text: `Revision ${resolved.revisionNumber} is now effective on ${resolved.phase}.`,
                  }
                : {
                    tone: 'warn',
                    text: `The staged revision ended ${resolved?.status ?? 'without a switch'}; the previous revision stays effective.`,
                  },
            );
            this.changed.emit();
            this.loadInspector();
          }
        }
      },
      error: (e: unknown) => {
        this.refreshing.set(false);
        if (!quiet) this.state.set(failureState(e, 'The binding could not be read.'));
      },
    });
  }

  loadInspector(): void {
    this.inspectorState.set(LOADING);
    this.api.inspector(this.bindingId()).subscribe({
      next: (r) => {
        this.inspectorState.set(envelopeState(r, 'The inspector could not be read.'));
        this.inspectorAt.set(new Date().toISOString());
      },
      error: (e: unknown) =>
        this.inspectorState.set(failureState(e, 'The inspector could not be read.')),
    });
  }

  loadDecisions(skip: number): void {
    const sid = this.decisionStrategy().trim();
    this.decisionSkip.set(Math.max(0, skip));
    this.selectedDecisionId.set(null);
    this.decisionState.set(LOADING);
    this.api
      .decisions(this.bindingId(), {
        strategyId: sid && Number.isInteger(Number(sid)) ? Number(sid) : null,
        skip: this.decisionSkip(),
        take: DECISIONS_PAGE,
      })
      .subscribe({
        next: (r) => {
          this.decisionState.set(envelopeState(r, 'The decision records could not be read.'));
          this.decisionsAt.set(new Date().toISOString());
        },
        error: (e: unknown) =>
          this.decisionState.set(failureState(e, 'The decision records could not be read.')),
      });
  }

  readRecord(d: BindingDecision) {
    return readScoreRecord(d.score!);
  }

  private resetEdit(b: ResearchBinding): void {
    if (this.editOpen()) return; // never overwrite what the person is typing
    this.editUsage.set((b.usage as BindingUsage) ?? 'Optional');
    this.editThreshold.set(b.decisionThreshold);
    this.editDescription.set(b.description ?? '');
    this.editOutputs.set(outputsText(b.outputs));
  }

  confirmTitle(): string {
    const k = this.confirmKind();
    const a = this.binding()?.alias;
    return k === 'archive'
      ? `Archive binding:${a}?`
      : k === 'restore'
        ? `Restore binding:${a}?`
        : `Save the changes to binding:${a}?`;
  }

  confirmMessage(): string {
    const k = this.confirmKind();
    const b = this.binding();
    if (k === 'archive')
      return `binding:${b?.alias} stops resolving for strategies and charts. Its revisions and history are kept, and it can be restored.`;
    if (k === 'restore')
      return `binding:${b?.alias} resolves again with its current effective revisions.`;
    return 'A usage, output or threshold change makes the model-reading evidence of every bound strategy stale (their next gate needs a new backtest). It can be changed back the same way.';
  }

  applyConfirmed(): void {
    const b = this.binding();
    const kind = this.confirmKind();
    if (!b || !kind) return;
    const body =
      kind === 'edit'
        ? {
            expectedVersion: b.version,
            usage: this.editUsage(),
            decisionThreshold:
              String(this.editThreshold()).trim() === '' ? null : Number(this.editThreshold()),
            description: this.editDescription(),
            outputs: parseOutputs(this.editOutputs()).outputs,
          }
        : { expectedVersion: b.version, archive: kind === 'archive' };
    this.busy.set(true);
    this.api.updateBinding(b.id, body).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.confirmKind.set(null);
        const w = writeResult(res, 'The binding was not changed.');
        if (w.kind === 'ok') {
          this.editOpen.set(false);
          this.notice.set({
            tone: 'ok',
            text:
              kind === 'edit'
                ? 'Binding saved.'
                : kind === 'archive'
                  ? 'Binding archived.'
                  : 'Binding restored.',
          });
          this.load(true);
          this.changed.emit();
        } else this.notice.set({ tone: w.kind === 'pending' ? 'info' : 'error', text: w.message });
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.confirmKind.set(null);
        const w = writeErrorResult(e, 'The binding was not changed.');
        this.notice.set({ tone: w.kind === 'refused' ? 'error' : 'warn', text: w.message });
      },
    });
  }

  openRollback(phase: BindingPhase): void {
    this.rollbackError.set(null);
    this.rollbackPhase.set(phase);
  }

  rollback(reason: string): void {
    const b = this.binding();
    const phase = this.rollbackPhase();
    if (!b || !phase) return;
    this.busy.set(true);
    this.rollbackError.set(null);
    this.api.rollback(b.id, { phase, reason }).subscribe({
      next: (res) => {
        this.busy.set(false);
        const w = writeResult(res, 'The rollback was refused.');
        if (w.kind === 'refused') {
          this.rollbackError.set(w.message);
          return;
        }
        this.rollbackPhase.set(null);
        if (w.kind === 'pending') {
          this.notice.set({ tone: 'info', text: w.message });
          return;
        }
        const d = w.kind === 'ok' ? w.data : null;
        this.notice.set({
          tone: 'warn',
          text:
            d?.message ||
            (d?.restoredRevisionId
              ? `Rolled back: revision #${d.restoredRevisionId} restores release #${d.restoredReleaseId}.`
              : `Rolled back: nothing is effective on ${phase} now.`),
        });
        this.load(true);
        this.loadInspector();
        this.changed.emit();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const w = writeErrorResult(e, 'The rollback was refused.');
        if (w.kind === 'refused') this.rollbackError.set(w.message);
        else {
          this.rollbackPhase.set(null);
          this.notice.set({ tone: 'warn', text: w.message });
        }
      },
    });
  }

  onQualified(): void {
    // Quiet: a loud reload empties the detail and would destroy the qualify panel with its result (the gates).
    this.load(true);
    this.changed.emit();
  }
}
