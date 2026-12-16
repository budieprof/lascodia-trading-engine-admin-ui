import { DatePipe, NgTemplateOutlet } from '@angular/common';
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

import { AuthService } from '@core/auth/auth.service';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import {
  USAGES,
  replicaSummaryText,
  numText,
  outputsText,
  parseOutputs,
  pctText,
  pineUsage,
  replicaWait,
  revisionIntervals,
  rollbackConsequence,
  shortHash,
  stagedRevision,
  timelinePosition,
  timelineSpan,
  usageMeaning,
  writeErrorResult,
  writeResult,
  type RevisionInterval,
} from '../../model/binding-logic';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { readScoreRecord } from '../../model/study-status';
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
 * One model binding (W6): its contract and Pine usage, edits (`studio.bind`, edit token), revisions with their
 * Paper/Live EFFECTIVE INTERVALS (timeline + table, qualification records), the replica-checked switch of a staged
 * revision (followed through `researchStudioBindingRevision` / `researchStudioReplicaReport` tickles + catch-up reads), qualify and rollback (`studio.release`, reason dialog),
 * the inspector (output meanings, confidence definition, calibration error, coverage) and the decision records with
 * the engine's score quality flags. A binding never activates a strategy.
 */
@Component({
  selector: 'app-rs-binding-detail',
  providers: [BindingWatchService],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    NgTemplateOutlet,
    FormsModule,
    PanelStateComponent,
    QualificationRecordComponent,
    QualifyPanelComponent,
    ReasonDialogComponent,
    ConfirmDialogComponent,
  ],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  template: `
    <app-rs-panel-state [state]="state()" emptyText="This binding has no data." (retry)="load()" />
    @if (binding(); as b) {
      <section class="panel" aria-labelledby="rs-bd-title" data-testid="rs-binding-detail">
        <div class="panel__head">
          <h2 id="rs-bd-title">
            binding:{{ b.alias }} <span class="badge">{{ b.scope }}</span>
            <span class="badge">{{ b.usage }}</span>
            @if (b.isArchived) {
              <span class="badge badge--Superseded">archived</span>
            }
          </h2>
          <span class="row">
            <button
              type="button"
              class="btn"
              (click)="load()"
              [disabled]="state().status === 'loading'"
            >
              Refresh
            </button>
            <button type="button" class="link" (click)="closed.emit()">Close</button>
          </span>
        </div>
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

        <div class="grid2">
          <div>
            <h3>Contract</h3>
            <dl class="kv" data-testid="rs-binding-contract">
              <dt>Market</dt>
              <dd>{{ b.symbol }} {{ b.timeframe }}</dd>
              <dt>Target key</dt>
              <dd class="mono">{{ b.targetKey }}</dd>
              <dt>Usage</dt>
              <dd>{{ b.usage }} — {{ usageMeaning(b.usage) }}</dd>
              <dt>Decision threshold</dt>
              <dd>{{ b.decisionThreshold }}</dd>
              <dt>Outputs</dt>
              <dd>
                @for (o of outputEntries(); track o[0]) {
                  <code>{{ o[0] }}</code> → {{ o[1] }}{{ $last ? '' : ', ' }}
                } @empty {
                  probability (default), raw
                }
              </dd>
              <dt>Scope</dt>
              <dd>
                {{
                  b.strategyId
                    ? 'strategy #' +
                      b.strategyId +
                      ' (wins over an organisation binding of the same alias)'
                    : 'organisation'
                }}
              </dd>
              @if (b.description) {
                <dt>Description</dt>
                <dd>{{ b.description }}</dd>
              }
              <dt>Created</dt>
              <dd>
                {{ b.createdBy }} · {{ b.createdAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC ·
                version {{ b.version }}
              </dd>
            </dl>
          </div>
          <div>
            <h3>Pine usage</h3>
            <pre class="usage" data-testid="rs-binding-pine">{{ pine().join('\\n') }}</pre>
            <p class="muted small">
              Aliases are string literals (computed names do not compile). Each decision reads the
              revision effective at its decision time; a paper session reads Paper (else Live), a
              live session Live only.
            </p>
          </div>
        </div>

        @if (canBind()) {
          <details class="mt" [open]="editOpen()" (toggle)="editOpen.set($any($event.target).open)">
            <summary>
              Change the binding (usage, threshold, outputs, description) or archive it
            </summary>
            <div class="row mt">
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
                Decision threshold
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
                class="btn btn-primary"
                [disabled]="editProblems().length > 0 || busy()"
                (click)="confirmKind.set('edit')"
                data-testid="rs-binding-save"
              >
                Save changes…
              </button>
              <button
                type="button"
                class="btn btn-danger"
                [disabled]="busy()"
                (click)="confirmKind.set(b.isArchived ? 'restore' : 'archive')"
              >
                {{ b.isArchived ? 'Restore…' : 'Archive…' }}
              </button>
            </div>
          </details>
        }
      </section>

      <!-- Effective revisions -->
      <section class="panel" aria-labelledby="rs-bd-revs">
        <div class="panel__head">
          <h3 id="rs-bd-revs">Revisions and effective intervals</h3>
          <span class="row">
            <app-rs-qualify-panel [binding]="b" (qualified)="onQualified()" />
            @if (canRelease()) {
              <button
                type="button"
                class="btn btn-danger"
                [disabled]="!b.activePaper"
                (click)="openRollback('Paper')"
                data-testid="rs-rollback-paper"
              >
                Roll back Paper…
              </button>
              <button
                type="button"
                class="btn btn-danger"
                [disabled]="!b.activeLive"
                (click)="openRollback('Live')"
                data-testid="rs-rollback-live"
              >
                Roll back Live…
              </button>
            }
          </span>
        </div>
        <p class="small">
          Effective now — Paper: {{ effectiveText(b.activePaper) }} · Live:
          {{ effectiveText(b.activeLive) }}
        </p>
        @if (staged(); as st) {
          <div
            class="banner banner--info"
            role="status"
            aria-live="polite"
            data-testid="rs-binding-staged"
          >
            <strong
              >Revision {{ st.revisionNumber }} ({{ st.phase }}, release #{{ st.releaseId }}) is
              staged.</strong
            >
            {{ wait().text }}
            @if (st.stageDeadlineUtc) {
              Deadline {{ st.stageDeadlineUtc | date: 'd MMM HH:mm:ss' : 'UTC' }} UTC: past it the
              switch fails and the previous revision stays effective.
            }
            <span class="muted small" data-testid="rs-binding-watch">{{
              watch.mode() === 'live'
                ? 'Live: the switch and each replica report update this view as they happen.'
                : 'Live updates unavailable: checking periodically until they are back.'
            }}</span>
          </div>
        }
        @for (ph of phases; track ph) {
          @let list = intervals()[ph];
          <h4>{{ ph }}</h4>
          @if (list.length) {
            @let span = spanOf(list);
            @if (span) {
              <div
                class="track"
                role="img"
                [attr.aria-label]="ph + ' effective intervals; the table below lists them'"
              >
                @for (i of list; track i.revision.id) {
                  @let pos = position(i, span);
                  @if (pos) {
                    <span
                      [class]="
                        'seg' + (i.current ? ' seg--current' : '') + ' seg--' + i.revision.status
                      "
                      [style.left.%]="pos.left"
                      [style.width.%]="pos.width"
                      [title]="'Revision ' + i.revision.revisionNumber + ' — ' + i.revision.status"
                    ></span>
                  }
                }
              </div>
            }
            <div class="scroll">
              <table class="tbl" [attr.data-testid]="'rs-binding-revisions-' + ph">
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
                    <th scope="col">Rev</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Status</th>
                    <th scope="col">Release / trial</th>
                    <th scope="col">Effective from</th>
                    <th scope="col">Effective to</th>
                    <th scope="col">Predecessor</th>
                    <th scope="col">Bundle</th>
                    <th scope="col">Runtime contract</th>
                    <th scope="col">By</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of list; track i.revision.id) {
                    @let r = i.revision;
                    <tr [class.sel]="i.current">
                      <th scope="row">{{ r.revisionNumber }}</th>
                      <td>{{ r.kind }}</td>
                      <td>
                        <span [class]="'badge badge--' + r.status">{{ r.status }}</span>
                        @if (i.current) {
                          <span class="small"> (effective)</span>
                        }
                      </td>
                      <td>#{{ r.releaseId }} / #{{ r.trialId }}</td>
                      <td>
                        {{
                          r.effectiveFromUtc
                            ? (r.effectiveFromUtc | date: 'd MMM y HH:mm' : 'UTC')
                            : i.neverEffective
                              ? 'never effective'
                              : '—'
                        }}
                      </td>
                      <td>
                        {{
                          r.effectiveToUtc
                            ? (r.effectiveToUtc | date: 'd MMM y HH:mm' : 'UTC')
                            : i.current
                              ? 'now'
                              : '—'
                        }}
                      </td>
                      <td>{{ r.predecessorRevisionId ? '#' + r.predecessorRevisionId : '—' }}</td>
                      <td class="mono" [title]="r.bundleHash">{{ short(r.bundleHash) }}</td>
                      <td class="mono small">{{ r.runtimeContract }}</td>
                      <td class="small">
                        {{ r.createdBy }}<br />{{ r.createdAtUtc | date: 'd MMM HH:mm' : 'UTC' }}
                      </td>
                    </tr>
                    <tr>
                      <td colspan="10">
                        <details>
                          <summary>
                            Revision {{ r.revisionNumber }}:
                            {{ r.reason ?? 'qualification record' }}
                            @if (r.replicas.length) {
                              · {{ r.replicas.length }} replica report(s)
                            }
                          </summary>
                          <app-rs-qualification-record [record]="recordOf(r)" />
                          <p class="small" [attr.data-testid]="'rs-replica-summary-' + r.id">
                            {{ replicaSummaryText(r.replicaSummary) }}
                          </p>
                          @if (r.replicaSummary?.reports?.length) {
                            <table class="tbl">
                              <caption class="sr-only">
                                Replica reports recorded for revision
                                {{
                                  r.revisionNumber
                                }}
                              </caption>
                              <thead>
                                <tr>
                                  <th scope="col">Process</th>
                                  <th scope="col">State</th>
                                  <th scope="col">Bundle</th>
                                  <th scope="col">Load ms</th>
                                  <th scope="col">Max vector Δ</th>
                                  <th scope="col">Error</th>
                                  <th scope="col">Reported</th>
                                </tr>
                              </thead>
                              <tbody>
                                @for (x of r.replicaSummary!.reports; track x.processKey) {
                                  <tr>
                                    <th scope="row">{{ x.role }} · {{ x.hostName }}</th>
                                    <td>{{ x.state }}</td>
                                    <td>
                                      <code>{{ short(x.loadedBundleHash) }}</code>
                                    </td>
                                    <td>{{ num(x.loadMilliseconds, 1) }}</td>
                                    <td>{{ num(x.maxVectorDifference, 12) }}</td>
                                    <td>{{ x.error ?? '—' }}</td>
                                    <td>{{ x.reportedAtUtc | date: 'd MMM HH:mm:ss' : 'UTC' }}</td>
                                  </tr>
                                }
                              </tbody>
                            </table>
                          }
                          @if (r.replicas.length) {
                            <ng-container
                              [ngTemplateOutlet]="replicaTable"
                              [ngTemplateOutletContext]="{ rows: r.replicas }"
                            />
                          }
                        </details>
                      </td>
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
      </section>

      <section class="panel" aria-labelledby="rs-bd-replicas">
        <h3 id="rs-bd-replicas">Replicas</h3>
        <p class="muted small">
          Every process that serves scores (money-path, research, monolith roles) loads a staged
          bundle, checks its hash and known vectors, then reports; the switch waits for every
          expected replica alive within the stale window.
        </p>
        @if (b.replicas.length) {
          <ng-container
            [ngTemplateOutlet]="replicaTable"
            [ngTemplateOutletContext]="{ rows: b.replicas }"
          />
        } @else {
          <p class="muted small" data-testid="rs-binding-no-replicas">
            No replica report for this binding yet.
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="rs-bd-insp">
        <div class="panel__head">
          <h3 id="rs-bd-insp">Inspector</h3>
          <button type="button" class="btn" (click)="loadInspector()">Refresh</button>
        </div>
        <app-rs-panel-state [state]="inspectorState()" (retry)="loadInspector()" />
        @if (inspector(); as ins) {
          <dl class="kv" data-testid="rs-binding-inspector">
            <dt>Pine alias</dt>
            <dd class="mono">{{ ins.pineAlias }}</dd>
            <dt>Usage</dt>
            <dd>{{ ins.usage }} — {{ ins.usageMeaning }}</dd>
            <dt>Estimator</dt>
            <dd>{{ ins.estimator }}</dd>
            <dt>Calibration</dt>
            <dd>{{ ins.calibration }}</dd>
            <dt>Decision threshold</dt>
            <dd>{{ ins.decisionThreshold }}</dd>
            <dt>Calibration window</dt>
            <dd>
              ECE {{ num(ins.calibrationWindowEce, 4) }} · Brier
              {{ num(ins.calibrationWindowBrier, 4) }} · {{ ins.calibrationRows ?? '—' }} rows
            </dd>
            <dt>Live calibration</dt>
            <dd>ECE {{ num(ins.liveEce, 4) }} over {{ ins.liveResolved }} resolved decisions</dd>
            <dt>Coverage</dt>
            <dd>
              @for (c of coverageEntries(); track c[0]) {
                {{ c[0] }} {{ pct(c[1]) }}{{ $last ? '' : ' · ' }}
              } @empty {
                no decisions yet
              }
            </dd>
            <dt>Effective</dt>
            <dd>
              Paper {{ effectiveText(ins.effectivePaper) }} · Live
              {{ effectiveText(ins.effectiveLive) }}
            </dd>
          </dl>
          <h4>Outputs</h4>
          <table class="tbl">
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
                  <td>{{ o.meaning }}</td>
                </tr>
              }
            </tbody>
          </table>
          <h4><code>lascodia.ml.confidence</code></h4>
          <p class="small" data-testid="rs-binding-confidence">{{ ins.confidenceDefinition }}</p>
          <h4>Availability rule</h4>
          <p class="small">{{ ins.availabilityRule }}</p>
        }
      </section>

      <section class="panel" aria-labelledby="rs-bd-dec">
        <div class="panel__head">
          <h3 id="rs-bd-dec">Decision records</h3>
          <span class="row">
            <label class="field">
              Strategy id
              <input
                class="input"
                inputmode="numeric"
                [ngModel]="decisionStrategy()"
                (ngModelChange)="decisionStrategy.set($event)"
                (keydown.enter)="loadDecisions(0)"
                style="width: 8em"
              />
            </label>
            <button type="button" class="btn" (click)="loadDecisions(0)">Apply</button>
          </span>
        </div>
        <app-rs-panel-state
          [state]="decisionState()"
          emptyText="No decision recorded for this binding (no bound strategy has taken a tradable bar yet)."
          (retry)="loadDecisions(decisionSkip())"
        />
        @if (decisions().length) {
          <div class="scroll">
            <table class="tbl" data-testid="rs-binding-decisions">
              <caption class="sr-only">
                Decision records with score quality
              </caption>
              <thead>
                <tr>
                  <th scope="col">Decision</th>
                  <th scope="col">Strategy / mode</th>
                  <th scope="col">Revision / release</th>
                  <th scope="col">Score</th>
                  <th scope="col">Quality</th>
                  <th scope="col">Calibrated / raw</th>
                  <th scope="col">Required</th>
                  <th scope="col">Entries (attempted / refused)</th>
                  <th scope="col">Missing / refusal</th>
                </tr>
              </thead>
              <tbody>
                @for (d of decisions(); track d.id) {
                  @let q = d.score ? readRecord(d) : null;
                  <tr>
                    <td>{{ d.decisionTimeUtc | date: 'd MMM y HH:mm' : 'UTC' }}</td>
                    <td>#{{ d.strategyId }} · {{ d.mode }}</td>
                    <td>
                      {{ d.bindingRevisionId ? '#' + d.bindingRevisionId : '—' }} /
                      {{ d.releaseId ? '#' + d.releaseId : '—' }}
                    </td>
                    <td>
                      @if (d.score; as sc) {
                        <details>
                          <summary>record</summary>
                          <dl class="kv small">
                            <dt>Feed</dt>
                            <dd>{{ sc.feedKey ?? '—' }}</dd>
                            <dt>Features available</dt>
                            <dd>
                              {{
                                sc.featureAvailableAtUtc
                                  ? (sc.featureAvailableAtUtc | date: 'd MMM HH:mm:ss' : 'UTC')
                                  : '—'
                              }}
                              ({{ sc.featuresAvailable ?? '—' }} finite)
                            </dd>
                            <dt>Score available</dt>
                            <dd>{{ sc.scoreAvailableAtUtc | date: 'd MMM HH:mm:ss' : 'UTC' }}</dd>
                            <dt>Expires</dt>
                            <dd>
                              {{
                                sc.expiresAtUtc
                                  ? (sc.expiresAtUtc | date: 'd MMM HH:mm:ss' : 'UTC')
                                  : '—'
                              }}
                            </dd>
                            <dt>Inference</dt>
                            <dd>
                              {{ num(sc.inferenceMilliseconds, 1) }} ms · delay
                              {{ sc.inferenceDelayMilliseconds ?? '—' }} ms
                            </dd>
                            <dt>Training</dt>
                            <dd>
                              {{ sc.trainingRef ?? '—' }} · cutoff
                              {{
                                sc.trainingCutoffUtc
                                  ? (sc.trainingCutoffUtc | date: 'd MMM y' : 'UTC')
                                  : '—'
                              }}
                              · labels
                              {{
                                sc.labelCutoffUtc
                                  ? (sc.labelCutoffUtc | date: 'd MMM y' : 'UTC')
                                  : '—'
                              }}
                            </dd>
                            <dt>Digests</dt>
                            <dd class="mono">
                              features {{ short(sc.featureManifestDigest) }} · model
                              {{ short(sc.modelDigest) }} · calibrator
                              {{ short(sc.calibratorDigest) }}
                            </dd>
                            <dt>Source / phase</dt>
                            <dd>{{ sc.source }} / {{ sc.phase }}</dd>
                            <dt>Outcome</dt>
                            <dd>
                              {{ sc.label ?? 'unresolved' }}
                              @if (sc.netR !== null) {
                                · {{ sc.netR }} R
                              }
                            </dd>
                          </dl>
                        </details>
                      } @else {
                        no score record
                      }
                    </td>
                    <td>
                      @if (q) {
                        <span
                          [class]="'state state--' + q.state"
                          [title]="q.detail"
                          data-testid="rs-score-quality"
                          >{{ q.label }}</span
                        >
                        @for (f of q.flags; track f) {
                          <span class="badge">{{ f }}</span>
                        }
                      } @else {
                        —
                      }
                    </td>
                    <td>{{ num(d.calibrated, 4) }} / {{ num(d.raw, 4) }}</td>
                    <td>{{ d.required ? 'yes' : 'no' }}</td>
                    <td>{{ d.entriesAttempted }} / {{ d.entriesRefused }}</td>
                    <td class="small">
                      {{ d.missingReason ?? '' }}{{ d.missingReason && d.refusalReason ? ' · ' : ''
                      }}{{ d.refusalReason ?? '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="row mt">
            <button
              type="button"
              class="btn"
              [disabled]="decisionSkip() === 0"
              (click)="loadDecisions(decisionSkip() - pageSize)"
            >
              Newer
            </button>
            <span class="small"
              >{{ decisionSkip() + 1 }}–{{ decisionSkip() + decisions().length }}</span
            >
            <button
              type="button"
              class="btn"
              [disabled]="decisions().length < pageSize"
              (click)="loadDecisions(decisionSkip() + pageSize)"
            >
              Older
            </button>
          </div>
        }
      </section>

      <app-rs-reason-dialog
        [open]="rollbackPhase() !== null"
        [title]="'Roll back ' + (rollbackPhase() ?? '') + ' of binding:' + b.alias"
        [message]="rollbackText()"
        confirmLabel="Roll back now"
        tone="danger"
        [busy]="busy()"
        [error]="rollbackError()"
        (confirmed)="rollback($event)"
        (cancelled)="rollbackPhase.set(null)"
      />
      <app-confirm-dialog
        [open]="confirmKind() !== null"
        [title]="confirmTitle()"
        [message]="confirmMessage()"
        [confirmLabel]="
          confirmKind() === 'archive' ? 'Archive' : confirmKind() === 'restore' ? 'Restore' : 'Save'
        "
        [confirmVariant]="confirmKind() === 'archive' ? 'destructive' : 'primary'"
        [loading]="busy()"
        (confirm)="applyConfirmed()"
        (cancelled)="confirmKind.set(null)"
      />
    }

    <ng-template #replicaTable let-rows="rows">
      <div class="scroll">
        <table class="tbl" data-testid="rs-replicas">
          <thead>
            <tr>
              <th scope="col">Process</th>
              <th scope="col">Role</th>
              <th scope="col">Host</th>
              <th scope="col">State</th>
              <th scope="col">Loaded bundle</th>
              <th scope="col">Load</th>
              <th scope="col">Error</th>
              <th scope="col">Reported</th>
              <th scope="col">Last seen</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows; track r.processKey) {
              <tr>
                <td class="mono small">{{ r.processKey }}</td>
                <td>{{ r.role }}</td>
                <td>{{ r.hostName }}</td>
                <td>
                  <span [class]="'badge badge--' + r.state">{{ r.state }}</span>
                </td>
                <td class="mono">{{ short(r.loadedBundleHash) }}</td>
                <td>
                  {{ r.loadMilliseconds !== null ? num(r.loadMilliseconds, 0) + ' ms' : '—' }}
                </td>
                <td class="small">{{ r.error ?? '' }}</td>
                <td>
                  {{ r.reportedAtUtc ? (r.reportedAtUtc | date: 'd MMM HH:mm:ss' : 'UTC') : '—' }}
                </td>
                <td>
                  {{ r.lastSeenAtUtc ? (r.lastSeenAtUtc | date: 'd MMM HH:mm:ss' : 'UTC') : '—' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>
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
  readonly usageMeaning = usageMeaning;
  readonly short = (h: string | null | undefined) => shortHash(h);
  readonly num = numText;
  readonly pct = (v: number | null | undefined) => pctText(v);

  readonly state = signal<PanelState<ResearchBinding>>(IDLE);
  readonly binding = computed(() => this.state().data);
  readonly inspectorState = signal<PanelState<BindingInspector>>(IDLE);
  readonly inspector = computed(() => this.inspectorState().data);
  readonly decisionState = signal<PanelState<BindingDecision[]>>(IDLE);
  readonly decisions = computed(() => this.decisionState().data ?? []);
  readonly decisionSkip = signal(0);
  readonly decisionStrategy = signal('');
  readonly notice = signal<{ tone: 'ok' | 'error' | 'warn' | 'info'; text: string } | null>(null);
  readonly busy = signal(false);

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
  readonly rollbackText = computed(() => {
    const b = this.binding();
    const ph = this.rollbackPhase();
    return b && ph ? rollbackConsequence(b, ph) : '';
  });

  readonly pine = computed(() => {
    const b = this.binding();
    return b ? pineUsage(b) : [];
  });
  readonly outputEntries = computed(() => Object.entries(this.binding()?.outputs ?? {}));
  readonly coverageEntries = computed(() => Object.entries(this.inspector()?.coverage ?? {}));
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
  readonly wait = computed(() => {
    const st = this.staged();
    const b = this.binding();
    return replicaWait(st?.replicas.length ? st.replicas : (b?.replicas ?? []), st?.bundleHash);
  });

  readonly watch = inject(BindingWatchService);

  constructor() {
    effect(() => {
      this.bindingId();
      untracked(() => {
        this.decisionSkip.set(0);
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

  load(quiet = false): void {
    const id = this.bindingId();
    const wasStaged = this.staged();
    if (!quiet) this.state.set(LOADING);
    this.api.binding(id).subscribe({
      next: (r) => {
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
        if (!quiet) this.state.set(failureState(e, 'The binding could not be read.'));
      },
    });
  }

  loadInspector(): void {
    this.inspectorState.set(LOADING);
    this.api.inspector(this.bindingId()).subscribe({
      next: (r) => this.inspectorState.set(envelopeState(r, 'The inspector could not be read.')),
      error: (e: unknown) =>
        this.inspectorState.set(failureState(e, 'The inspector could not be read.')),
    });
  }

  loadDecisions(skip: number): void {
    const sid = this.decisionStrategy().trim();
    this.decisionSkip.set(Math.max(0, skip));
    this.decisionState.set(LOADING);
    this.api
      .decisions(this.bindingId(), {
        strategyId: sid && Number.isInteger(Number(sid)) ? Number(sid) : null,
        skip: this.decisionSkip(),
        take: DECISIONS_PAGE,
      })
      .subscribe({
        next: (r) =>
          this.decisionState.set(envelopeState(r, 'The decision records could not be read.')),
        error: (e: unknown) =>
          this.decisionState.set(failureState(e, 'The decision records could not be read.')),
      });
  }

  readRecord(d: BindingDecision) {
    return readScoreRecord(d.score!);
  }

  recordOf(r: BindingRevision) {
    return r.qualification;
  }

  readonly replicaSummaryText = replicaSummaryText;

  spanOf(list: RevisionInterval[]) {
    return timelineSpan(list);
  }

  position(i: RevisionInterval, span: { min: number; max: number }) {
    return timelinePosition(i, span);
  }

  effectiveText(r: BindingRevision | null | undefined): string {
    if (!r) return 'nothing';
    return `revision ${r.revisionNumber} (release #${r.releaseId}) since ${r.effectiveFromUtc ? new Date(r.effectiveFromUtc).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—'}`;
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
    return k === 'archive'
      ? 'Archive this binding?'
      : k === 'restore'
        ? 'Restore this binding?'
        : 'Save the binding changes?';
  }

  confirmMessage(): string {
    const k = this.confirmKind();
    const b = this.binding();
    if (k === 'archive')
      return `binding:${b?.alias} stops resolving for strategies and charts. Its revisions and history are kept.`;
    if (k === 'restore')
      return `binding:${b?.alias} resolves again with its current effective revisions.`;
    return 'A usage, output or threshold change makes the model-reading evidence of every bound strategy stale (their next gate needs a new backtest).';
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
