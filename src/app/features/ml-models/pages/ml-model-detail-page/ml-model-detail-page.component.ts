import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { DatePipe, DecimalPipe } from '@angular/common';

import { MLModelsService } from '@core/services/ml-models.service';
import { NotificationService } from '@core/notifications/notification.service';
import type {
  DriftAlertDto,
  MLModelDto,
  MLModelFeatureImportanceDto,
  MLTrainingRunDiagnosticsDto,
  MLTrainingRunDto,
  RollbackMLModelRequest,
} from '@core/api/api.types';

import { StatusBadgeComponent } from '@shared/components/status-badge/status-badge.component';
import { CardSkeletonComponent } from '@shared/components/feedback/card-skeleton.component';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { EmptyStateComponent } from '@shared/components/feedback/empty-state.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { MLModelHealthPanelComponent } from '../../components/ml-model-health-panel/ml-model-health-panel.component';
import { MiRelatedLinksComponent } from '@features/strategy-intelligence/market/components/mi-related-links/mi-related-links.component';
import { modelMarketLinks } from '@features/strategy-intelligence/market/model/market-links';

@Component({
  selector: 'app-ml-model-detail-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    StatusBadgeComponent,
    CardSkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    ConfirmDialogComponent,
    MLModelHealthPanelComponent,
    MiRelatedLinksComponent,
  ],
  template: `
    <div class="page">
      @if (loading()) {
        <app-card-skeleton [lines]="10" />
      } @else if (model()) {
        @if (model(); as m) {
          <div class="title-row">
            <div class="title-left">
              <button type="button" class="btn-back" (click)="goBack()" aria-label="Back">
                &larr;
              </button>
              <h1 class="title">ML Model #{{ m.id }}</h1>
              @if (m.isActive) {
                <span class="active-pill">Active</span>
              } @else {
                <app-status-badge [status]="m.status" type="default" />
              }
            </div>
            <div class="title-actions">
              <!-- Activation puts this model in front of live signals and
                   deactivates the serving one, so it asks first (it fired on a
                   single click). Rollback acts on whichever model is serving the
                   pair, so it is offered only on that model's own page. -->
              @if (!m.isActive) {
                <button
                  type="button"
                  class="btn btn-primary"
                  (click)="showActivate.set(true)"
                  [disabled]="busy()"
                >
                  Activate
                </button>
              } @else {
                <button
                  type="button"
                  class="btn btn-warning"
                  (click)="showRollback.set(true)"
                  [disabled]="busy()"
                >
                  Rollback to Prior
                </button>
              }
            </div>
          </div>

          <!-- Follow-ups 2026-12-23: the SX-2 regime labels this model acted on (smx.read; renders nothing without it). -->
          <app-mi-related-links [links]="marketLinks()" testId="ml-model-market-links" />
          @if (m.status === 'Failed' && failureMessage(); as msg) {
            <div class="failure-banner" role="alert">
              <div class="failure-title">Training failed</div>
              <pre class="failure-msg">{{ msg }}</pre>
              @if (linkedTrainingRun(); as run) {
                <div class="failure-meta">
                  Run #{{ run.id }} · started {{ run.startedAt | date: 'MMM d, yyyy HH:mm' }}
                  @if (run.completedAt) {
                    · failed {{ run.completedAt | date: 'MMM d, yyyy HH:mm' }}
                  }
                </div>
              }
            </div>
          }

          <!-- Model health panel — quality-metric breakdown with interpretation
               warnings (F1/accuracy mismatch, OOS collapse, calibration drift,
               fragility), walk-forward summary, and the engine's lifecycle-log
               timeline. Surfaces the "why did this model fail" reasoning that
               used to require operators to read engine logs or query the
               MLModelLifecycleLog table directly. -->
          <app-ml-model-health-panel
            [model]="m"
            style="display: block; margin-bottom: var(--space-5);"
          />

          <section class="card">
            <header class="card-head"><h3>Model Information</h3></header>
            <dl class="grid">
              <div class="item">
                <dt>Symbol</dt>
                <dd>{{ m.symbol ?? '—' }}</dd>
              </div>
              <div class="item">
                <dt>Timeframe</dt>
                <dd>{{ m.timeframe }}</dd>
              </div>
              <div class="item">
                <dt>Version</dt>
                <dd class="mono">{{ m.modelVersion ?? '—' }}</dd>
              </div>
              <div class="item">
                <dt>Status</dt>
                <dd>{{ m.status }}</dd>
              </div>
              <div class="item">
                <dt>Active</dt>
                <dd>{{ m.isActive ? 'Yes' : 'No' }}</dd>
              </div>
              <div class="item">
                <dt>File Path</dt>
                <dd class="mono">{{ m.filePath || '—' }}</dd>
              </div>
              <div class="item">
                <dt>Direction Accuracy</dt>
                <dd class="mono">
                  {{
                    m.directionAccuracy !== null
                      ? (m.directionAccuracy * 100 | number: '1.2-2') + '%'
                      : '—'
                  }}
                </dd>
              </div>
              <div class="item">
                <dt>Magnitude RMSE</dt>
                <!-- The model row often has no RMSE while the producing run's
                     diagnostics do; both cards must show the same number. -->
                <dd class="mono">
                  {{ modelRmse(m) !== null ? (modelRmse(m) | number: '1.4-4') : '—' }}
                </dd>
              </div>
              <div class="item">
                <dt>Training Samples</dt>
                <dd class="mono">{{ m.trainingSamples | number }}</dd>
              </div>
              <div class="item">
                <dt>Trained At</dt>
                <dd>{{ m.trainedAt | date: 'MMM d, yyyy HH:mm' }}</dd>
              </div>
              <div class="item">
                <dt>Activated At</dt>
                <dd>{{ m.activatedAt ? (m.activatedAt | date: 'MMM d, yyyy HH:mm') : '—' }}</dd>
              </div>
            </dl>
          </section>

          <!-- Training quality metrics — fields from the producing run's
               diagnostics (Sharpe / F1 / EV / Brier / abstention) plus the
               learner architecture + hyperparam audit trail. -->
          <section class="card">
            <header class="card-head">
              <h3>Training Quality Metrics</h3>
              @if (producingDiagnostics()) {
                <span class="card-sub mono">run #{{ producingDiagnostics()!.id }}</span>
              }
            </header>
            @if (producingDiagnosticsLoading()) {
              <app-card-skeleton [lines]="4" />
            } @else if (producingDiagnostics(); as d) {
              <dl class="grid">
                <div class="item">
                  <dt>Direction Accuracy</dt>
                  <dd class="mono">
                    {{
                      d.directionAccuracy !== null
                        ? (d.directionAccuracy * 100 | number: '1.2-2') + '%'
                        : '—'
                    }}
                  </dd>
                </div>
                <div class="item">
                  <dt>F1 Score</dt>
                  <dd class="mono">
                    {{ d.f1Score !== null ? (d.f1Score | number: '1.3-3') : '—' }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Sharpe Ratio</dt>
                  <dd class="mono">
                    {{ d.sharpeRatio !== null ? (d.sharpeRatio | number: '1.3-3') : '—' }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Expected Value</dt>
                  <dd class="mono">
                    {{ d.expectedValue !== null ? (d.expectedValue | number: '1.4-4') : '—' }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Brier Score</dt>
                  <dd class="mono">
                    {{ d.brierScore !== null ? (d.brierScore | number: '1.4-4') : '—' }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Magnitude RMSE</dt>
                  <dd class="mono">
                    {{ d.magnitudeRMSE !== null ? (d.magnitudeRMSE | number: '1.4-4') : '—' }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Abstention Rate</dt>
                  <dd class="mono">
                    {{
                      d.abstentionRate !== null
                        ? (d.abstentionRate * 100 | number: '1.2-2') + '%'
                        : '—'
                    }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Abstention Precision</dt>
                  <dd class="mono">
                    {{
                      d.abstentionPrecision !== null
                        ? (d.abstentionPrecision * 100 | number: '1.2-2') + '%'
                        : '—'
                    }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Label Imbalance</dt>
                  <dd class="mono">
                    {{
                      d.labelImbalanceRatio !== null
                        ? (d.labelImbalanceRatio | number: '1.3-3')
                        : '—'
                    }}
                  </dd>
                </div>
                <div class="item">
                  <dt>Training Duration</dt>
                  <dd class="mono">{{ formatDurationMs(d.trainingDurationMs) }}</dd>
                </div>
                <div class="item">
                  <dt>Total Samples</dt>
                  <dd class="mono">{{ d.totalSamples | number }}</dd>
                </div>
                <div class="item">
                  <dt>Attempts</dt>
                  <dd class="mono" [class.muted]="d.attemptCount === 0">
                    {{ attemptsLabel(d.attemptCount) }}
                  </dd>
                </div>
              </dl>
            } @else {
              <p class="muted" style="padding: var(--space-4)">
                No diagnostics available — this model wasn't produced by a tracked training run, or
                the diagnostic record was pruned.
              </p>
            }
          </section>

          <!-- Learner architecture + hyperparams + training-flag audit -->
          @if (producingDiagnostics(); as d) {
            <section class="card">
              <header class="card-head">
                <h3>Architecture &amp; Hyperparameters</h3>
              </header>
              <dl class="grid">
                <div class="item">
                  <dt>Learner Architecture</dt>
                  <dd class="mono">{{ d.learnerArchitecture || '—' }}</dd>
                </div>
                <div class="item">
                  <dt>Trigger Type</dt>
                  <dd>{{ d.triggerType }}</dd>
                </div>
                <div class="item">
                  <dt>Drift Trigger</dt>
                  <dd class="mono">{{ d.driftTriggerType ?? '—' }}</dd>
                </div>
                <div class="item">
                  <dt>Training Flags</dt>
                  <dd class="mono">{{ trainingFlagSummary(d) ?? 'none' }}</dd>
                </div>
                <div class="item">
                  <dt>Dataset Hash</dt>
                  <dd class="mono trunc">{{ d.datasetHash ?? '—' }}</dd>
                </div>
                <div class="item">
                  <dt>Candle Range</dt>
                  <dd class="mono">
                    @if (d.candleIdRangeStart !== null && d.candleIdRangeEnd !== null) {
                      {{ d.candleIdRangeStart | number }} – {{ d.candleIdRangeEnd | number }}
                    } @else {
                      —
                    }
                  </dd>
                </div>
              </dl>
              @if (d.hyperparamConfigJson) {
                <details class="hp-block">
                  <summary>Hyperparameters</summary>
                  <pre class="mono code-block">{{ prettyJson(d.hyperparamConfigJson) }}</pre>
                </details>
              }
              @if (d.cvFoldScoresJson) {
                <details class="hp-block">
                  <summary>CV fold scores</summary>
                  <pre class="mono code-block">{{ prettyJson(d.cvFoldScoresJson) }}</pre>
                </details>
              }
            </section>
          }

          <section class="card">
            <header class="card-head">
              <h3>Recent Training Runs</h3>
              <span class="card-sub">{{ m.symbol }} · {{ m.timeframe }}</span>
            </header>
            @if (trainingRunsLoading()) {
              <app-card-skeleton [lines]="4" />
            } @else if (trainingRuns().length > 0) {
              <!-- Scrolls inside the card: .card clips overflow, so at tablet width the
                   right-hand columns were cut off with no way to reach them. -->
              <div class="table-scroll">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Run</th>
                      <th>Status</th>
                      <th>Started</th>
                      <th>Duration</th>
                      <th class="num">Dir Acc</th>
                      <th class="num">Mag RMSE</th>
                      <th class="num">Samples</th>
                      <th>Model</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (run of trainingRuns(); track run.id) {
                      <tr
                        [class.row-current]="run.mlModelId === m.id"
                        [class.row-clickable]="true"
                        [class.row-expanded]="expandedRunId() === run.id"
                        (click)="toggleRun(run.id)"
                        (keydown.enter)="toggleRun(run.id)"
                        (keydown.space)="$event.preventDefault(); toggleRun(run.id)"
                        tabindex="0"
                        [attr.aria-expanded]="expandedRunId() === run.id"
                      >
                        <td class="mono nowrap">
                          <span
                            class="caret"
                            [class.caret-open]="expandedRunId() === run.id"
                            aria-hidden="true"
                          >
                            ›
                          </span>
                          #{{ run.id }}
                        </td>
                        <td>
                          <app-status-badge [status]="run.status" type="default" />
                        </td>
                        <td class="nowrap">{{ run.startedAt | date: 'MMM d, HH:mm' }}</td>
                        <td class="mono">{{ runDuration(run) }}</td>
                        <td class="num mono">
                          {{
                            run.directionAccuracy !== null
                              ? (run.directionAccuracy * 100 | number: '1.2-2') + '%'
                              : '—'
                          }}
                        </td>
                        <td class="num mono">
                          {{
                            run.magnitudeRMSE !== null ? (run.magnitudeRMSE | number: '1.4-4') : '—'
                          }}
                        </td>
                        <td class="num mono">{{ run.totalSamples | number }}</td>
                        <td class="mono">
                          @if (run.mlModelId; as mid) {
                            @if (mid === m.id) {
                              <span class="self-tag">this model</span>
                            } @else {
                              <a
                                [routerLink]="['/ml-models', mid]"
                                (click)="$event.stopPropagation()"
                                >#{{ mid }}</a
                              >
                            }
                          } @else {
                            —
                          }
                        </td>
                      </tr>
                      @if (expandedRunId() === run.id) {
                        <tr class="row-detail">
                          <td colspan="8">
                            @if (diagnosticsLoading()) {
                              <app-card-skeleton [lines]="3" />
                            } @else if (diagnostics(); as d) {
                              <div class="diag-grid">
                                @if (run.errorMessage) {
                                  <div class="diag-item diag-error">
                                    <dt>Error message</dt>
                                    <dd class="mono">{{ run.errorMessage }}</dd>
                                  </div>
                                }
                                <div class="diag-item">
                                  <dt>Architecture</dt>
                                  <dd class="mono">{{ d.learnerArchitecture }}</dd>
                                </div>
                                <div class="diag-item">
                                  <dt>Trigger</dt>
                                  <dd>{{ d.triggerType }}</dd>
                                </div>
                                <div class="diag-item">
                                  <dt>Priority</dt>
                                  <dd class="mono">{{ d.priority }}</dd>
                                </div>
                                <div class="diag-item">
                                  <dt>Attempts</dt>
                                  <dd class="mono" [class.muted]="d.attemptCount === 0">
                                    {{ attemptsLabel(d.attemptCount) }}
                                  </dd>
                                </div>
                                @if (d.f1Score !== null) {
                                  <div class="diag-item">
                                    <dt>F1</dt>
                                    <dd class="mono">{{ d.f1Score | number: '1.3-3' }}</dd>
                                  </div>
                                }
                                @if (d.brierScore !== null) {
                                  <div class="diag-item">
                                    <dt>Brier</dt>
                                    <dd class="mono">{{ d.brierScore | number: '1.4-4' }}</dd>
                                  </div>
                                }
                                @if (d.sharpeRatio !== null) {
                                  <div class="diag-item">
                                    <dt>Sharpe</dt>
                                    <dd class="mono">{{ d.sharpeRatio | number: '1.2-2' }}</dd>
                                  </div>
                                }
                                @if (d.expectedValue !== null) {
                                  <div class="diag-item">
                                    <dt>Expected Value</dt>
                                    <dd class="mono">{{ d.expectedValue | number: '1.4-4' }}</dd>
                                  </div>
                                }
                                @if (d.abstentionRate !== null) {
                                  <div class="diag-item">
                                    <dt>Abstention</dt>
                                    <dd class="mono">
                                      {{ (d.abstentionRate * 100 | number: '1.1-1') + '%' }}
                                    </dd>
                                  </div>
                                }
                                @if (d.labelImbalanceRatio !== null) {
                                  <div class="diag-item">
                                    <dt>Label imbalance</dt>
                                    <dd class="mono">
                                      {{ d.labelImbalanceRatio | number: '1.2-2' }}
                                    </dd>
                                  </div>
                                }
                                @if (d.datasetHash) {
                                  <div class="diag-item">
                                    <dt>Dataset hash</dt>
                                    <dd class="mono trunc">{{ d.datasetHash }}</dd>
                                  </div>
                                }
                                @if (trainingFlagSummary(d); as flags) {
                                  <div class="diag-item diag-wide">
                                    <dt>Flags</dt>
                                    <dd>{{ flags }}</dd>
                                  </div>
                                }
                                @if (d.hyperparamConfigJson) {
                                  <div class="diag-item diag-wide">
                                    <dt>Hyperparameters</dt>
                                    <dd>
                                      <pre class="json">{{
                                        prettyJson(d.hyperparamConfigJson)
                                      }}</pre>
                                    </dd>
                                  </div>
                                }
                              </div>
                            } @else {
                              <p class="muted">Diagnostics unavailable for this run.</p>
                            }
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <app-empty-state
                title="No training runs found"
                [description]="
                  'No recent training runs match ' + m.symbol + ' / ' + m.timeframe + '.'
                "
              />
            }
          </section>

          <section class="card">
            <header class="card-head">
              <h3>Feature Importance</h3>
              <span class="card-sub">
                {{ m.symbol ?? 'all symbols' }} · {{ m.timeframe }} ·
                {{ featureImportanceSource() }}
              </span>
            </header>
            @if (featureImportanceLoading()) {
              <app-card-skeleton [lines]="6" />
            } @else if (featureImportance(); as fi) {
              @if (fi.features.length > 0) {
                <div class="feature-meta">
                  <span>
                    {{ fi.contributingModelCount }}
                    {{ fi.contributingModelCount === 1 ? 'model' : 'models' }} contributed
                  </span>
                  <span>·</span>
                  <span>
                    Kendall τ {{ fi.meanKendallTau | number: '1.2-2' }}
                    <em class="muted-inline">(rank-correlation across architectures)</em>
                  </span>
                  @if (fi.consensusComputedAt) {
                    <span>·</span>
                    <span> Computed {{ fi.consensusComputedAt | date: 'MMM d, HH:mm' }} </span>
                  }
                </div>
                <div class="fi-bars">
                  <!-- Diverging bars about a zero line: consensus importance can be
                       zero or negative, and a one-sided track rendered those as
                       empty grey bars that read as "no data". Non-zero values keep
                       a minimum visible width so one dominant feature cannot hide
                       the other twenty-four; the exact value is always printed. -->
                  @for (f of topFeatures(); track f.feature) {
                    <div class="fi-row" [title]="featureTooltip(f)">
                      <div class="fi-name mono">{{ f.feature }}</div>
                      <div class="fi-bar-track diverging">
                        <span class="fi-zero" aria-hidden="true"></span>
                        @if (f.meanImportance !== 0) {
                          <div
                            class="fi-bar-fill"
                            [class.neg]="f.meanImportance < 0"
                            [class.fi-low-agreement]="f.agreementScore < 0.5"
                            [style.width.%]="barHalfWidth(f.meanImportance)"
                            [style.left.%]="
                              f.meanImportance < 0 ? 50 - barHalfWidth(f.meanImportance) : 50
                            "
                          ></div>
                        }
                      </div>
                      <div class="fi-value mono" [class.muted]="f.meanImportance === 0">
                        {{ f.meanImportance | number: '1.4-4' }}
                      </div>
                      <div class="fi-agree mono" [class.muted]="f.agreementScore < 0.5">
                        {{ (f.agreementScore * 100 | number: '1.0-0') + '%' }}
                      </div>
                    </div>
                  }
                </div>
              } @else if (fi.mrmrFallback.length > 0) {
                <div class="feature-meta">
                  <span>
                    Cross-architecture consensus not yet computed for this pair — falling back to
                    MRMR ranking.
                  </span>
                </div>
                <!-- MRMR scores are relevance minus redundancy and go negative for
                     most features; the one-sided track clamped those to empty
                     grey bars (24 of 25 on #918) that read as "no data". Same
                     diverging treatment as the consensus bars. The list is in
                     MRMR selection order, which is greedy — not sorted by score. -->
                <div class="fi-bars">
                  @for (f of fi.mrmrFallback; track f.featureName) {
                    <div class="fi-row" [title]="mrmrTooltip(f)">
                      <div class="fi-name mono">{{ f.featureName }}</div>
                      <div class="fi-bar-track diverging">
                        <span class="fi-zero" aria-hidden="true"></span>
                        @if (f.mrmrScore !== 0) {
                          <div
                            class="fi-bar-fill"
                            [class.neg]="f.mrmrScore < 0"
                            [style.width.%]="mrmrHalfWidth(f.mrmrScore)"
                            [style.left.%]="f.mrmrScore < 0 ? 50 - mrmrHalfWidth(f.mrmrScore) : 50"
                          ></div>
                        }
                      </div>
                      <div class="fi-value mono" [class.muted]="f.mrmrScore === 0">
                        {{ f.mrmrScore | number: '1.4-4' }}
                      </div>
                      <div class="fi-agree mono" title="MRMR selection order">
                        #{{ f.mrmrRank + 1 }}
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <app-empty-state
                  title="No feature-importance data yet"
                  description="MLFeatureConsensusWorker hasn't produced a snapshot for this symbol/timeframe, and no MRMR ranking has been computed."
                />
              }
            } @else {
              <app-empty-state
                title="Feature importance unavailable"
                description="Failed to load consensus snapshot."
              />
            }
          </section>

          <section class="card">
            <header class="card-head">
              <h3>Drift Alerts</h3>
              <span class="card-sub">
                {{ m.symbol ?? 'all symbols' }} · every timeframe
                @if (driftAlertTotal() > driftAlerts().length) {
                  · latest {{ driftAlerts().length }} of {{ driftAlertTotal() | number }}
                }
              </span>
            </header>
            @if (driftAlertsLoading()) {
              <app-card-skeleton [lines]="3" />
            } @else if (groupedDriftAlerts().length > 0) {
              <!-- Scrolls inside the card: .card clips overflow, so at tablet width the
                   right-hand columns were cut off with no way to reach them. -->
              <div class="table-scroll">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Severity</th>
                      <!-- The engine rarely records a detector; a column of dashes says nothing. -->
                      @if (hasDetectorInfo()) {
                        <th>Detector</th>
                      }
                      <th>Last Triggered</th>
                      <th class="num">Count</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of groupedDriftAlerts(); track a.key) {
                      <tr>
                        <td>{{ a.alertType }}</td>
                        <td>
                          <span class="pill" [attr.data-sev]="a.severity">{{ a.severity }}</span>
                        </td>
                        @if (hasDetectorInfo()) {
                          <td class="mono">{{ a.detectorType ?? '—' }}</td>
                        }
                        <td>
                          {{ a.lastTriggeredAt ? (a.lastTriggeredAt | date: 'MMM d, HH:mm') : '—' }}
                        </td>
                        <td class="num mono">{{ a.count }}</td>
                        <td>
                          @if (a.activeCount > 0) {
                            <!-- Rows are grouped; the Count column already carries
                                 the multiplicity, so the pill just says "Active". -->
                            <span
                              class="pill pill-active"
                              [title]="a.activeCount + ' of ' + a.count + ' still active'"
                              >Active</span
                            >
                          } @else if (a.autoResolvedCount > 0) {
                            <span class="pill pill-resolved">Auto-resolved</span>
                          } @else {
                            <span class="pill">Inactive</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <app-empty-state
                title="No drift alerts"
                [description]="
                  'No active or recent drift alerts on ' + (m.symbol ?? 'this symbol') + '.'
                "
              />
            }
          </section>

          <section class="card">
            <header class="card-head"><h3>Related</h3></header>
            <div class="related">
              <a class="related-link" routerLink="/ml-models"
                >Model registry <span aria-hidden="true">&rarr;</span></a
              >
              <a class="related-link" [routerLink]="['/drift-report']"
                >Drift report <span aria-hidden="true">&rarr;</span></a
              >
              <a class="related-link" routerLink="/ml-models/training-queue"
                >Training queue <span aria-hidden="true">&rarr;</span></a
              >
            </div>
          </section>
        }
      } @else {
        <app-error-state
          title="Model not found"
          [message]="errorMessage()"
          retryLabel="Back"
          (retry)="goBack()"
        />
      }

      <app-confirm-dialog
        [open]="showActivate()"
        title="Activate this model?"
        [message]="
          'Model #' +
          (model()?.id ?? '—') +
          ' will start serving live predictions for ' +
          (model()?.symbol ?? '—') +
          ' / ' +
          (model()?.timeframe ?? '—') +
          '. The model serving that pair now will be deactivated.'
        "
        confirmLabel="Activate"
        [loading]="busy()"
        (confirm)="onActivate()"
        (cancelled)="showActivate.set(false)"
      />

      <app-confirm-dialog
        [open]="showRollback()"
        title="Rollback to Prior Model"
        [message]="
          'Rollback to the most recent superseded model for ' +
          (model()?.symbol ?? '—') +
          ' / ' +
          (model()?.timeframe ?? '—') +
          '? The current active model will be deactivated.'
        "
        confirmLabel="Rollback"
        confirmVariant="destructive"
        [loading]="busy()"
        (confirm)="onRollback()"
        (cancelled)="showRollback.set(false)"
      />
    </div>
  `,
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
      }
      .title-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--space-4);
        flex-wrap: wrap;
      }
      .title-left {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }
      .btn-back {
        width: 36px;
        height: 36px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-secondary);
        color: var(--text-secondary);
      }
      .btn-back:hover {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .title {
        font-size: var(--text-xl);
        font-weight: var(--font-semibold);
        margin: 0;
      }
      .active-pill {
        display: inline-flex;
        padding: 2px 10px;
        border-radius: var(--radius-full);
        background: rgba(52, 199, 89, 0.12);
        color: #248a3d;
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
      }
      .title-actions {
        display: flex;
        gap: var(--space-2);
      }
      .btn {
        height: 36px;
        padding: 0 var(--space-4);
        border-radius: var(--radius-full);
        border: none;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .btn-primary {
        background: var(--accent);
        color: white;
      }
      .btn-primary:hover:not(:disabled) {
        background: var(--accent-hover);
      }
      .btn-warning {
        background: rgba(255, 149, 0, 0.15);
        color: #c93400;
      }
      .btn-warning:hover:not(:disabled) {
        background: rgba(255, 149, 0, 0.25);
      }
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .card-head {
        padding: var(--space-4) var(--space-5);
        border-bottom: 1px solid var(--border);
      }
      .card-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        margin: 0;
      }
      .item {
        padding: var(--space-3) var(--space-5);
        border-bottom: 1px solid var(--border);
        border-right: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }
      .item:nth-child(3n) {
        border-right: none;
      }
      .item dt {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: var(--font-medium);
        margin: 0;
      }
      .item dd {
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        color: var(--text-primary);
        margin: 0;
      }
      .item dd.mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
      }
      /* Links in one left-aligned row. The registry link was a default-styled
         <button> stretched across the card with its label centred, sitting
         above a left-aligned anchor. */
      .related {
        padding: var(--space-4) var(--space-5);
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-3) var(--space-6);
      }
      .related-link {
        color: var(--accent);
        cursor: pointer;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        text-decoration: none;
      }
      .related-link:hover {
        text-decoration: underline;
      }
      .note {
        padding: var(--space-4);
        background: var(--bg-primary);
        border: 1px dashed var(--border);
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        color: var(--text-secondary);
        margin: 0;
      }
      .card-head {
        display: flex;
        align-items: baseline;
        gap: var(--space-3);
      }
      .card-sub {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        font-family: 'SF Mono', 'Fira Code', monospace;
      }
      .failure-banner {
        background: rgba(255, 59, 48, 0.08);
        border: 1px solid rgba(255, 59, 48, 0.3);
        border-radius: var(--radius-md);
        padding: var(--space-4) var(--space-5);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .failure-title {
        font-weight: var(--font-semibold);
        color: #d70015;
        font-size: var(--text-sm);
      }
      .failure-msg {
        margin: 0;
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
        color: var(--text-primary);
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 200px;
        overflow: auto;
      }
      .failure-meta {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .table {
        width: 100%;
        border-collapse: collapse;
      }
      .table th,
      .table td {
        padding: var(--space-3) var(--space-5);
        text-align: left;
        border-bottom: 1px solid var(--border);
        font-size: var(--text-sm);
      }
      .table tbody tr:last-child td {
        border-bottom: none;
      }
      .table th {
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .table td.num,
      .table th.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .table td.mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
      }
      .row-current {
        background: rgba(0, 113, 227, 0.06);
      }
      .self-tag {
        display: inline-flex;
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: rgba(0, 113, 227, 0.12);
        color: var(--accent);
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
      }
      .pill {
        display: inline-flex;
        padding: 2px 10px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-tertiary);
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
      }
      .pill[data-sev='Critical'] {
        background: rgba(255, 59, 48, 0.12);
        color: #d70015;
      }
      /* The engine's AlertSeverity is Info | Medium | High | Critical; only
         Critical and Info had a colour, so a High drift alert rendered as a
         neutral grey pill. */
      .pill[data-sev='High'] {
        background: rgba(255, 149, 0, 0.14);
        color: var(--warning);
      }
      .pill[data-sev='Medium'] {
        background: rgba(255, 204, 0, 0.14);
        color: #b38f00;
      }
      :host-context([data-theme='dark']) .pill[data-sev='Medium'] {
        color: #ffd60a;
      }
      .pill[data-sev='Warning'] {
        background: rgba(255, 149, 0, 0.12);
        color: #c93400;
      }
      .pill[data-sev='Info'] {
        background: rgba(0, 113, 227, 0.12);
        color: var(--accent);
      }
      .pill-active {
        background: rgba(255, 149, 0, 0.12);
        color: #c93400;
      }
      .pill-resolved {
        background: rgba(52, 199, 89, 0.12);
        color: #248a3d;
      }
      .table-scroll {
        overflow-x: auto;
      }
      .table td.nowrap {
        white-space: nowrap;
      }
      .row-clickable {
        cursor: pointer;
      }
      .row-clickable:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
      }
      .row-clickable:hover {
        background: var(--bg-tertiary);
      }
      .row-expanded {
        background: var(--bg-tertiary);
      }
      .caret {
        display: inline-block;
        width: 12px;
        margin-right: var(--space-1);
        color: var(--text-tertiary);
        transition: transform 0.15s ease;
      }
      .caret-open {
        transform: rotate(90deg);
      }
      .row-detail > td {
        padding: var(--space-4) var(--space-5);
        background: var(--bg-primary);
      }
      .diag-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--space-3) var(--space-5);
      }
      .diag-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .diag-item dt {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: var(--font-medium);
      }
      .diag-item dd {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .diag-item dd.mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
      }
      .diag-item dd.trunc {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Quality + architecture cards */
      .grid .item dd.trunc {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        display: block;
        max-width: 100%;
      }
      .hp-block {
        margin-top: var(--space-3);
        padding: 0 var(--space-4) var(--space-3);
      }
      .hp-block summary {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        color: var(--text-secondary);
        cursor: pointer;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: var(--space-2) 0;
      }
      .hp-block summary:hover {
        color: var(--text-primary);
      }
      .code-block {
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        padding: var(--space-3);
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: 11px;
        color: var(--text-primary);
        overflow-x: auto;
        line-height: 1.6;
        margin: 0;
        white-space: pre-wrap;
        word-wrap: break-word;
      }
      .diag-wide {
        grid-column: 1 / -1;
      }
      .diag-error dd {
        color: #d70015;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .json {
        margin: 0;
        padding: var(--space-3);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
        color: var(--text-primary);
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 240px;
        overflow: auto;
      }
      .muted {
        margin: 0;
        color: var(--text-tertiary);
        font-size: var(--text-sm);
      }
      @media (max-width: 768px) {
        .diag-grid {
          grid-template-columns: 1fr;
        }
      }
      .feature-meta {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
        align-items: baseline;
        padding: var(--space-3) var(--space-5);
        font-size: var(--text-xs);
        color: var(--text-secondary);
        border-bottom: 1px solid var(--border);
      }
      .muted-inline {
        color: var(--text-tertiary);
        font-style: normal;
      }
      .fi-bars {
        padding: var(--space-3) var(--space-5);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .fi-row {
        display: grid;
        grid-template-columns: 200px 1fr 80px 50px;
        align-items: center;
        gap: var(--space-3);
        font-size: var(--text-sm);
      }
      .fi-name {
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .fi-bar-track {
        height: 8px;
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
        overflow: hidden;
      }
      .fi-bar-track.diverging {
        position: relative;
      }
      .fi-zero {
        position: absolute;
        left: 50%;
        top: -2px;
        bottom: -2px;
        width: 1px;
        background: var(--text-tertiary);
        opacity: 0.6;
      }
      .fi-bar-fill {
        height: 100%;
        background: var(--accent);
        border-radius: var(--radius-full);
        transition: width 0.2s ease;
      }
      .fi-bar-track.diverging .fi-bar-fill {
        position: absolute;
        top: 0;
        min-width: 2px;
        border-radius: 0 var(--radius-full) var(--radius-full) 0;
      }
      .fi-bar-track.diverging .fi-bar-fill.neg {
        background: var(--loss);
        border-radius: var(--radius-full) 0 0 var(--radius-full);
      }
      .fi-bar-fill.fi-low-agreement {
        background: rgba(255, 149, 0, 0.7);
      }
      .fi-value.muted,
      dd.muted {
        color: var(--text-tertiary);
      }
      .fi-value {
        text-align: right;
        font-size: var(--text-xs);
        font-variant-numeric: tabular-nums;
      }
      .fi-agree {
        text-align: right;
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .fi-agree.muted {
        color: var(--text-tertiary);
      }
      @media (max-width: 768px) {
        .fi-row {
          grid-template-columns: 120px 1fr 70px 40px;
          font-size: var(--text-xs);
        }
      }
      @media (max-width: 768px) {
        .grid {
          grid-template-columns: 1fr;
        }
        .item {
          border-right: none;
        }
      }
    `,
  ],
})
export class MLModelDetailPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(MLModelsService);
  private readonly notifications = inject(NotificationService);

  readonly model = signal<MLModelDto | null>(null);
  /** SX-2 regime history of this model (its symbol + timeframe when it has one symbol; null = all symbols, left off). */
  readonly marketLinks = computed(() => {
    const m = this.model();
    return m
      ? modelMarketLinks(
          { modelId: m.id, symbol: m.symbol, timeframe: m.timeframe },
          'ml-model-market',
        )
      : [];
  });
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly showRollback = signal(false);
  readonly showActivate = signal(false);

  readonly trainingRuns = signal<MLTrainingRunDto[]>([]);
  readonly trainingRunsLoading = signal(false);
  readonly driftAlerts = signal<DriftAlertDto[]>([]);
  /** Server total for the symbol — the card shows the latest page only. */
  readonly driftAlertTotal = signal(0);
  readonly driftAlertsLoading = signal(false);

  readonly expandedRunId = signal<number | null>(null);
  readonly diagnostics = signal<MLTrainingRunDiagnosticsDto | null>(null);
  readonly diagnosticsLoading = signal(false);

  // Diagnostics for the training run that produced THIS model — surfaces
  // Sharpe / F1 / EV / Brier / learner architecture / hyperparams without
  // requiring the operator to expand a specific run row.
  readonly producingDiagnostics = signal<MLTrainingRunDiagnosticsDto | null>(null);
  readonly producingDiagnosticsLoading = signal(false);

  readonly featureImportance = signal<MLModelFeatureImportanceDto | null>(null);
  readonly featureImportanceLoading = signal(false);

  // Top-15 features keep the chart legible — beyond that, feature names crowd
  // the y-axis and the long tail is mostly low-signal noise.
  readonly topFeatures = computed(() => this.featureImportance()?.features.slice(0, 15) ?? []);

  // Bar widths are normalised to the largest |importance| of the *visible*
  // slice (not the full distribution), so the operator's eye is drawn to
  // relative differences among the features they can actually see.
  readonly topFeatureMax = computed(() => {
    const top = this.topFeatures();
    if (top.length === 0) return 1;
    return Math.max(...top.map((f) => Math.abs(f.meanImportance)), 1e-9);
  });

  /** Half-track width (0–50%) for a diverging bar; the zero line sits at 50%. */
  barHalfWidth(value: number): number {
    return Math.min(50, (Math.abs(value) / this.topFeatureMax()) * 50);
  }

  /** Model-row RMSE, falling back to the producing run's diagnostics. */
  modelRmse(m: MLModelDto): number | null {
    return m.magnitudeRMSE ?? this.producingDiagnostics()?.magnitudeRMSE ?? null;
  }

  /** A run that finished with zero attempts was not counted, not attempt-free. */
  attemptsLabel(count: number | null | undefined): string {
    return count == null || count === 0 ? 'not recorded' : String(count);
  }

  /** One duration format for the page: unit always attached, one decimal past a second. */
  formatDurationMs(ms: number | null | undefined): string {
    if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
    if (ms < 1000) return `${Math.round(ms)} ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
    if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
    return `${(ms / 3_600_000).toFixed(1)} h`;
  }

  readonly hasDetectorInfo = computed(() =>
    this.groupedDriftAlerts().some((a) => !!a.detectorType),
  );

  /** Largest |MRMR score| in the fallback list — the diverging bars' full half-width. */
  readonly mrmrFallbackMax = computed(() => {
    const fb = this.featureImportance()?.mrmrFallback ?? [];
    if (fb.length === 0) return 1;
    return Math.max(...fb.map((f) => Math.abs(f.mrmrScore)), 1e-9);
  });

  /** Half-track width (0–50%) for an MRMR diverging bar; the zero line sits at 50%. */
  mrmrHalfWidth(value: number): number {
    return Math.min(50, (Math.abs(value) / this.mrmrFallbackMax()) * 50);
  }

  /** What the Feature Importance card is actually showing — the subtitle claimed "consensus" for both. */
  readonly featureImportanceSource = computed(() => {
    const fi = this.featureImportance();
    if (fi && fi.features.length === 0 && fi.mrmrFallback.length > 0) return 'MRMR ranking';
    return 'cross-architecture consensus';
  });

  // Cache so re-expanding the same row doesn't re-fetch.
  private readonly diagCache = new Map<number, MLTrainingRunDiagnosticsDto>();

  // Drift alerts come back unfiltered by detector signature — for a degraded
  // model we routinely see 8+ identical (alertType, severity, detector) rows
  // that are just retriggers of the same condition. Group them so the table
  // shows one row per distinct alert with a count + a single "most recent
  // triggered" timestamp.
  readonly groupedDriftAlerts = computed(() => {
    const buckets = new Map<
      string,
      {
        key: string;
        alertType: string;
        severity: string;
        detectorType: string | null;
        lastTriggeredAt: string | null;
        count: number;
        activeCount: number;
        autoResolvedCount: number;
      }
    >();
    for (const a of this.driftAlerts()) {
      const key = `${a.alertType}|${a.severity}|${a.detectorType ?? ''}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.count += 1;
        if (a.isActive) existing.activeCount += 1;
        if (a.autoResolvedAt) existing.autoResolvedCount += 1;
        if (a.lastTriggeredAt) {
          if (!existing.lastTriggeredAt || a.lastTriggeredAt > existing.lastTriggeredAt) {
            existing.lastTriggeredAt = a.lastTriggeredAt;
          }
        }
      } else {
        buckets.set(key, {
          key,
          alertType: a.alertType,
          severity: a.severity,
          detectorType: a.detectorType,
          lastTriggeredAt: a.lastTriggeredAt,
          count: 1,
          activeCount: a.isActive ? 1 : 0,
          autoResolvedCount: a.autoResolvedAt ? 1 : 0,
        });
      }
    }
    return Array.from(buckets.values()).sort((x, y) => {
      // Active first, then by recency.
      if (x.activeCount !== y.activeCount) return y.activeCount - x.activeCount;
      const xt = x.lastTriggeredAt ?? '';
      const yt = y.lastTriggeredAt ?? '';
      return yt.localeCompare(xt);
    });
  });

  // The training run that produced this model (matched by mlModelId). For
  // Failed models this carries the operator-actionable error message; for
  // Completed models it lets the table mark "this model" inline.
  readonly linkedTrainingRun = computed<MLTrainingRunDto | null>(() => {
    const m = this.model();
    if (!m) return null;
    const direct = this.trainingRuns().find((r) => r.mlModelId === m.id);
    if (direct) return direct;
    // Fallback for Failed models that never linked back: surface the most
    // recent Failed run on the same symbol/timeframe so the operator at least
    // sees *some* failure context. Better than the previous static placeholder.
    if (m.status === 'Failed') {
      return this.trainingRuns().find((r) => r.status === 'Failed') ?? null;
    }
    return null;
  });

  readonly failureMessage = computed(() => this.linkedTrainingRun()?.errorMessage ?? null);

  /** Side-car fetches for the model on screen; cancelled when the route moves to another id. */
  private sideLoads = new Subscription();

  constructor() {
    // Follow the route, not a one-off snapshot: /ml-models/:id reuses this
    // component, so the "#920" link in Recent Training Runs (and the redirect
    // after a rollback) changed the URL while the page kept showing the old
    // model.
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = Number(params.get('id'));
      this.resetForModel();
      if (!id || Number.isNaN(id)) {
        this.loading.set(false);
        this.model.set(null);
        this.errorMessage.set('Invalid model id');
        return;
      }
      this.load(id);
    });
  }

  /** Clear everything that belongs to the previous model before loading another. */
  private resetForModel(): void {
    this.sideLoads.unsubscribe();
    this.sideLoads = new Subscription();
    this.expandedRunId.set(null);
    this.diagnostics.set(null);
    this.producingDiagnostics.set(null);
    this.trainingRuns.set([]);
    this.driftAlerts.set([]);
    this.driftAlertTotal.set(0);
    this.featureImportance.set(null);
    this.showActivate.set(false);
    this.showRollback.set(false);
  }

  goBack(): void {
    this.router.navigate(['/ml-models']);
  }

  onActivate(): void {
    const m = this.model();
    if (!m) return;
    this.busy.set(true);
    this.service.activate(m.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.showActivate.set(false);
        if (res.status) {
          this.notifications.success(`Model ${m.symbol} ${m.timeframe} activated`);
          this.resetForModel();
          this.load(m.id);
        } else {
          this.notifications.error(res.message ?? 'Activation failed');
        }
      },
      error: () => {
        this.busy.set(false);
        this.showActivate.set(false);
        this.notifications.error('Could not reach the engine — the model was not activated.');
      },
    });
  }

  onRollback(): void {
    const m = this.model();
    if (!m) return;
    const request: RollbackMLModelRequest = {
      symbol: m.symbol ?? undefined,
      timeframe: m.timeframe,
    };
    this.busy.set(true);
    this.service.rollback(request).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.showRollback.set(false);
        if (res.status) {
          this.notifications.success(res.message || 'Rolled back to prior model');
          // The engine answers the restored model's id (ResponseData<long>), not the model.
          if (typeof res.data === 'number' && res.data > 0) {
            this.router.navigate(['/ml-models', res.data]);
          } else {
            this.goBack();
          }
        } else {
          this.notifications.error(res.message ?? 'Rollback failed');
        }
      },
      error: () => {
        this.busy.set(false);
        this.showRollback.set(false);
        this.notifications.error('Could not reach the engine — nothing was rolled back.');
      },
    });
  }

  toggleRun(runId: number): void {
    if (this.expandedRunId() === runId) {
      this.expandedRunId.set(null);
      this.diagnostics.set(null);
      return;
    }
    this.expandedRunId.set(runId);
    const cached = this.diagCache.get(runId);
    if (cached) {
      this.diagnostics.set(cached);
      return;
    }
    this.diagnostics.set(null);
    this.diagnosticsLoading.set(true);
    this.service.getTrainingRunDiagnostics(runId).subscribe({
      next: (res) => {
        this.diagnosticsLoading.set(false);
        if (this.expandedRunId() !== runId) return; // user collapsed mid-flight
        if (res.data) {
          this.diagCache.set(runId, res.data);
          this.diagnostics.set(res.data);
        } else {
          this.diagnostics.set(null);
        }
      },
      error: () => {
        this.diagnosticsLoading.set(false);
        if (this.expandedRunId() === runId) this.diagnostics.set(null);
      },
    });
  }

  prettyJson(json: string | null | undefined): string {
    if (!json) return '';
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  }

  // Compact summary of the bool feature-flag fields so we don't render eight
  // separate rows for "smoteApplied: false". Only flips that are *on* show up,
  // mirroring how an operator scans a config diff.
  trainingFlagSummary(d: MLTrainingRunDiagnosticsDto): string | null {
    const flags = [
      d.isPretrainingRun && 'pretraining',
      d.isDistillationRun && 'distillation',
      d.isEmergencyRetrain && 'emergency-retrain',
      d.isMamlRun && `MAML(${d.mamlInnerSteps ?? '?'})`,
      d.smoteApplied && 'SMOTE',
      d.adversarialAugmentApplied && 'adversarial',
      d.mixupApplied && 'mixup',
      d.curriculumApplied && `curriculum(${d.curriculumFinalDifficulty?.toFixed?.(2) ?? '?'})`,
      d.nceLossUsed && 'NCE-loss',
      d.rareEventWeightingApplied && 'rare-event-weighting',
    ].filter(Boolean);
    return flags.length ? flags.join(' · ') : null;
  }

  runDuration(run: MLTrainingRunDto): string {
    if (!run.completedAt) return '—';
    const ms = new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime();
    return this.formatDurationMs(ms);
  }

  private load(id: number): void {
    this.loading.set(true);
    const sub = this.service.getById(id).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.data) {
          this.model.set(res.data);
          this.errorMessage.set(null);
          // Side-cars: training-run history (used to render the table AND to
          // resolve the linked run for the failure banner) + drift alerts.
          // Both are bounded fetches so a misbehaving symbol can't blow up
          // this page.
          this.loadTrainingRuns(res.data);
          this.loadDriftAlerts(res.data);
          this.loadFeatureImportance(res.data.id);
        } else {
          this.model.set(null);
          this.errorMessage.set(res.message ?? 'Model not found');
        }
      },
      error: () => {
        this.loading.set(false);
        this.model.set(null);
        this.errorMessage.set('Failed to load model');
      },
    });
    this.sideLoads.add(sub);
  }

  private loadTrainingRuns(m: MLModelDto): void {
    this.trainingRunsLoading.set(true);
    const sub = this.service
      .listTrainingRuns({
        currentPage: 1,
        itemCountPerPage: 10,
        filter: { symbol: m.symbol ?? undefined, timeframe: m.timeframe },
      })
      .subscribe({
        next: (res) => {
          this.trainingRunsLoading.set(false);
          this.trainingRuns.set(res.data?.data ?? []);
          this.loadProducingDiagnostics(m.id);
        },
        error: () => {
          this.trainingRunsLoading.set(false);
          this.trainingRuns.set([]);
        },
      });
    this.sideLoads.add(sub);
  }

  // Auto-fetch the diagnostics for the training run that PRODUCED this
  // model — that's the run carrying the quality-gate fields the operator
  // needs (Sharpe, F1, EV, Brier, abstention rate, learner architecture,
  // hyperparams, augmentation flags). The page already fetches diagnostics
  // on row-expand; this just makes the producing run's set surface
  // automatically without forcing the operator to scroll down and click.
  private loadProducingDiagnostics(modelId: number): void {
    const producing = this.trainingRuns().find((r) => r.mlModelId === modelId);
    if (!producing) {
      this.producingDiagnostics.set(null);
      return;
    }
    const cached = this.diagCache.get(producing.id);
    if (cached) {
      this.producingDiagnostics.set(cached);
      return;
    }
    this.producingDiagnosticsLoading.set(true);
    const sub = this.service.getTrainingRunDiagnostics(producing.id).subscribe({
      next: (res) => {
        this.producingDiagnosticsLoading.set(false);
        if (res.data) {
          this.diagCache.set(producing.id, res.data);
          this.producingDiagnostics.set(res.data);
        }
      },
      error: () => this.producingDiagnosticsLoading.set(false),
    });
    this.sideLoads.add(sub);
  }

  private loadFeatureImportance(id: number): void {
    this.featureImportanceLoading.set(true);
    const sub = this.service.getFeatureImportance(id).subscribe({
      next: (res) => {
        this.featureImportanceLoading.set(false);
        this.featureImportance.set(res.data ?? null);
      },
      error: () => {
        this.featureImportanceLoading.set(false);
        this.featureImportance.set(null);
      },
    });
    this.sideLoads.add(sub);
  }

  featureTooltip(f: {
    feature: string;
    meanImportance: number;
    stdImportance: number;
    agreementScore: number;
  }): string {
    return (
      `${f.feature}\n` +
      `mean importance: ${f.meanImportance.toFixed(4)}\n` +
      `std across architectures: ${f.stdImportance.toFixed(4)}\n` +
      `agreement: ${(f.agreementScore * 100).toFixed(0)}%`
    );
  }

  mrmrTooltip(f: {
    featureName: string;
    mrmrRank: number;
    mrmrScore: number;
    mutualInfoWithTarget: number;
    redundancyScore: number;
  }): string {
    return (
      `${f.featureName}\n` +
      `rank: ${f.mrmrRank + 1}\n` +
      `MRMR score: ${f.mrmrScore.toFixed(4)}\n` +
      `MI with target: ${f.mutualInfoWithTarget.toFixed(4)}\n` +
      `redundancy: ${f.redundancyScore.toFixed(4)}`
    );
  }

  private loadDriftAlerts(m: MLModelDto): void {
    if (!m.symbol) {
      this.driftAlerts.set([]);
      return;
    }
    this.driftAlertsLoading.set(true);
    const sub = this.service
      .listDriftReport({
        currentPage: 1,
        itemCountPerPage: 10,
        filter: { symbol: m.symbol },
      })
      .subscribe({
        next: (res) => {
          this.driftAlertsLoading.set(false);
          const rows = res.data?.data ?? [];
          this.driftAlerts.set(rows);
          this.driftAlertTotal.set(res.data?.pager?.totalItemCount ?? rows.length);
        },
        error: () => {
          this.driftAlertsLoading.set(false);
          this.driftAlerts.set([]);
        },
      });
    this.sideLoads.add(sub);
  }
}
