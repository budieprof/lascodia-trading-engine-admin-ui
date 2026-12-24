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
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkPagerComponent,
  RkSectionComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import {
  CAPABILITY_EFFECT,
  capabilityLabel,
  capabilityList,
  formatAge,
  isKnownCapability,
  isStaleVersion,
  opsDialog,
  opsHeadline,
  opsHeadlineLabel,
  opsHints,
  QUARANTINE_CAUSE_TEXT,
  slotSentence,
  type OpsChange,
} from '../../model/ops-logic';
import { StudioOpsApiService } from '../../services/studio-ops-api.service';
import {
  SNAPSHOT_QUARANTINE_CAUSES,
  type SnapshotQuarantine,
  type SnapshotQuarantineCause,
  type StudioNotebookResponse,
  type StudioOperations,
  type StudioSnapshotRow,
} from '../../types/ops.types';

const POLL_MS = 20_000;

type Pending = OpsChange;

const CAUSE_TEXT = QUARANTINE_CAUSE_TEXT;

/**
 * Research Studio operations (W10, plan §12; runbook `docs/runbooks/research-studio-operations.md` in the engine repo):
 * the platform kill switch for run admissions and batch work, per-capability switches, the notebook isolation response
 * and the organisation's dataset-snapshot quarantine. Every change carries the state's `expectedVersion` and a reason and
 * is audited; a stale version reloads the switches and says so. Never one click: every change goes through the reason
 * dialog. Reads are never gated by these switches, and `ops/*` itself is never gated (a switch is always undoable).
 *
 * Research UI kit (console redesign 2026-12-22): one as-of from the last successful 20 s poll, a "could not refresh"
 * bar that keeps the last state, the four slot figures as labelled facts, one card per kill switch, dialog titles that
 * name the action, tone by direction (stop = danger, reopen = primary), typed `PAUSE` / `REVOKE` for the platform-wide
 * stops, and the quarantine's affected studies as links.
 */
@Component({
  selector: 'app-ops-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkPagerComponent,
    RkSectionComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Platform · Research Studio operations"
      title="Studio operations"
      lede="Platform switches for Research Studio: run admissions, batch work, capabilities, notebook isolation and dataset-snapshot quarantine. Every change takes a reason and is audited."
      [kpis]="kpis()"
      kpiLabel="Operations now"
      [asOf]="ops() ? readAt() : undefined"
      [source]="ops() ? 'engine GET research-studio/ops · polling every 20 s' : null"
      [rail]="!!ops()"
      railLabel="Related, what this means and provenance"
      testId="rs-ops-shell"
    >
      @if (ops()) {
        <rk-chip rkStatus [state]="headlineState()" data-testid="rs-ops-headline" />
      }
      <ng-container rkActions>
        @if (dashboardUrl) {
          <a
            class="btn btn-sm"
            [href]="dashboardUrl"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="rs-ops-grafana"
          >
            Grafana dashboard ↗
          </a>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <p rkNotice class="notice notice--info small" data-testid="rs-ops-scope">
        Switches apply to <strong>every organisation</strong>; reads of studies and results are
        never blocked, and this page itself is never gated (a switch can always be undone).
      </p>
      @if (pollError(); as pe) {
        <p rkNotice class="notice notice--warn small" role="status" data-testid="rs-ops-stale">
          Could not refresh: {{ pe }} — showing the state read {{ readAtText() }}. The page keeps
          polling every 20 s.
        </p>
      }
      @if (notice(); as n) {
        <p
          rkNotice
          class="notice"
          [class.notice--ok]="n.tone === 'ok'"
          [class.notice--warn]="n.tone === 'warn'"
          [class.notice--bad]="n.tone === 'bad'"
          [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
          data-testid="rs-ops-notice"
        >
          {{ n.text }}
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            (click)="notice.set(null)"
            aria-label="Dismiss the notice"
          >
            ×
          </button>
        </p>
      }

      <rk-state
        [panel]="state()"
        emptyText="The engine returned no operations state."
        (retry)="load()"
      />

      @if (ops(); as o) {
        <rk-section
          title="Kill switch"
          hint="Pausing admissions defers new run requests (a retryable request with an id; the same request queues later). Pausing batch work stops claiming queued runs and building releases. Either way running work drains, committed work is kept and serving (scores, bindings) continues."
          testId="rs-ops-state"
        >
          @if (canManage() && (!o.state.admissionsPaused || !o.state.batchPaused)) {
            <button
              rkToolbar
              type="button"
              class="btn btn-sm"
              data-testid="rs-ops-pause-all"
              (click)="ask({ kind: 'admissions', admissionsPaused: true, batchPaused: true })"
            >
              Pause both…
            </button>
          }
          <div class="switches">
            <article class="switch" aria-labelledby="rs-ops-sw-adm">
              <header class="switch__head">
                <h4 id="rs-ops-sw-adm">Run admissions</h4>
                <rk-chip
                  [tone]="o.state.admissionsPaused ? 'bad' : 'ok'"
                  [label]="o.state.admissionsPaused ? 'Paused' : 'Open'"
                />
              </header>
              <p class="small" data-testid="rs-ops-admissions">
                {{
                  o.state.admissionsPaused
                    ? 'Paused — new run requests are deferred (retryable -429)'
                    : 'Open — run requests are admitted and queued'
                }}
              </p>
              @if (canManage()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [class.btn-danger]="!o.state.admissionsPaused"
                  [class.btn-primary]="o.state.admissionsPaused"
                  data-testid="rs-ops-toggle-admissions"
                  (click)="
                    ask({
                      kind: 'admissions',
                      admissionsPaused: !o.state.admissionsPaused,
                      batchPaused: o.state.batchPaused,
                    })
                  "
                >
                  {{ o.state.admissionsPaused ? 'Reopen admissions…' : 'Pause admissions…' }}
                </button>
              }
              <p class="small muted" data-testid="rs-ops-sw-changed-admissionsPaused">
                {{ switchChangeText(o, 'admissionsPaused') }}
              </p>
            </article>
            <article class="switch" aria-labelledby="rs-ops-sw-batch">
              <header class="switch__head">
                <h4 id="rs-ops-sw-batch">Batch work</h4>
                <rk-chip
                  [tone]="o.state.batchPaused ? 'bad' : 'ok'"
                  [label]="o.state.batchPaused ? 'Paused' : 'Running'"
                />
              </header>
              <p class="small" data-testid="rs-ops-batch">
                {{
                  o.state.batchPaused
                    ? 'Paused — nothing new is claimed, no release builds'
                    : 'Running — queued runs are claimed and releases built'
                }}
              </p>
              @if (canManage()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [class.btn-danger]="!o.state.batchPaused"
                  [class.btn-primary]="o.state.batchPaused"
                  data-testid="rs-ops-toggle-batch"
                  (click)="
                    ask({
                      kind: 'admissions',
                      admissionsPaused: o.state.admissionsPaused,
                      batchPaused: !o.state.batchPaused,
                    })
                  "
                >
                  {{ o.state.batchPaused ? 'Resume batch work…' : 'Pause batch work…' }}
                </button>
              }
              <p class="small muted" data-testid="rs-ops-sw-changed-batchPaused">
                {{ switchChangeText(o, 'batchPaused') }}
              </p>
            </article>
          </div>
          <p class="small muted last" data-testid="rs-ops-last-change">
            Last change to any switch:
            @if (o.state.changedAtUtc) {
              {{ stamp(o.state.changedAtUtc) }} by {{ o.state.changedBy ?? 'unknown' }}
              @if (o.state.reason) {
                — “{{ o.state.reason }}”
              }
            } @else {
              never changed
            }
            · state version {{ o.state.version }}
          </p>
          @if (!canManage()) {
            <rk-state
              status="noPermission"
              [compact]="true"
              title="Read only"
              permission="platform.research.manage"
              why="changing these switches affects every organisation"
            />
          }
        </rk-section>

        <rk-section
          title="Capacity and queue"
          hint="The Studio shares the platform's compute slots with ML training; training always keeps its reserved slots."
          testId="rs-ops-capacity"
        >
          <div
            class="capbar"
            role="img"
            [attr.aria-label]="slotSentence(o)"
            data-testid="rs-ops-capbar"
          >
            @if (o.computeBudgetSlots > 0) {
              <span
                class="capbar__seg capbar__seg--studio"
                [style.flex-grow]="studioShare(o)"
              ></span>
              <span
                class="capbar__seg capbar__seg--training"
                [style.flex-grow]="o.computeBudgetSlots - studioShare(o)"
              ></span>
            }
          </div>
          <p class="legend small">
            <span><i class="sw sw--studio" aria-hidden="true"></i> Studio may hold now</span>
            <span
              ><i class="sw sw--training" aria-hidden="true"></i> Kept for platform training</span
            >
          </p>
          <rk-fact-grid [facts]="capacityFacts()" [columns]="4" />
        </rk-section>

        @if (canManage()) {
          <rk-section
            title="Capabilities"
            [count]="disabledCount()"
            countNoun="disabled"
            hint="A disabled capability refuses its writes with HTTP 503 (“disabled by a platform operator”); reads, operations and usability routes are never gated."
            [flush]="true"
            testId="rs-ops-caps"
          >
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Studio capabilities table"
            >
              <table class="rk-table">
                <caption class="sr-only">
                  Studio capabilities
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Capability</th>
                    <th scope="col">State</th>
                    <th scope="col">Blocks when disabled</th>
                    <th scope="col">Last changed</th>
                    <th scope="col"><span class="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of capabilities(); track c) {
                    @let off = o.state.disabledCapabilities.includes(c);
                    <tr [attr.data-testid]="'rs-ops-cap-' + c">
                      <th scope="row">{{ capabilityLabel(c) }}</th>
                      <td>
                        <rk-chip
                          size="sm"
                          [tone]="off ? 'bad' : 'ok'"
                          [label]="off ? 'Disabled' : 'Enabled'"
                        />
                      </td>
                      <td class="rk-wrap small">{{ effectOf(c) }}</td>
                      <td
                        class="rk-wrap small muted"
                        [attr.data-testid]="'rs-ops-cap-changed-' + c"
                      >
                        {{ switchChangeText(o, 'capability:' + c) }}
                      </td>
                      <td class="act">
                        @if (isKnownCapability(c)) {
                          <button
                            type="button"
                            class="btn btn-sm"
                            [class.btn-danger]="!off"
                            [class.btn-primary]="off"
                            [attr.data-testid]="'rs-ops-cap-toggle-' + c"
                            (click)="ask({ kind: 'capability', capability: c, disabled: !off })"
                          >
                            {{ off ? 'Enable…' : 'Disable…' }}
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>

          <rk-section
            title="Notebook isolation"
            hint="The response to a suspected kernel escape or a leaked credential: stop admitting notebook sessions and, if needed, stop every active session and revoke its kernel credential now (each organisation’s history records it)."
            testId="rs-ops-notebooks"
          >
            <div class="nb-row">
              <rk-chip
                [tone]="o.state.notebookAdmissionDisabled ? 'bad' : 'ok'"
                [label]="
                  o.state.notebookAdmissionDisabled ? 'Admission disabled' : 'Admission open'
                "
              />
              <span class="small">{{ o.activeNotebooks }} active notebook session(s)</span>
            </div>
            <p class="small muted" data-testid="rs-ops-sw-changed-notebookAdmissionDisabled">
              {{ switchChangeText(o, 'notebookAdmissionDisabled') }}
            </p>
            <div class="row">
              @if (o.state.notebookAdmissionDisabled) {
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  data-testid="rs-ops-nb-enable"
                  (click)="
                    ask({ kind: 'notebooks', admissionDisabled: false, revokeActive: false })
                  "
                >
                  Re-enable notebook admission…
                </button>
              } @else {
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  data-testid="rs-ops-nb-disable"
                  (click)="ask({ kind: 'notebooks', admissionDisabled: true, revokeActive: false })"
                >
                  Disable admission…
                </button>
              }
              <button
                type="button"
                class="btn btn-sm btn-danger"
                data-testid="rs-ops-nb-revoke"
                (click)="ask({ kind: 'notebooks', admissionDisabled: true, revokeActive: true })"
              >
                Disable and revoke all active…
              </button>
            </div>
            @if (notebookResult(); as r) {
              <div class="notice notice--warn" role="status" data-testid="rs-ops-nb-result">
                <rk-fact-grid [facts]="notebookFacts(r)" [columns]="3" />
              </div>
            }
          </rk-section>
        }
      }

      <rk-section
        title="Quarantine a dataset snapshot"
        hint="The bad-dataset / leakage / contaminated-holdout response, in the ACTIVE organisation only."
        testId="rs-ops-quarantine"
      >
        <p class="small muted">
          Quarantines the snapshot’s content and everything derived from it — runs, trials (no
          reuse, no release or qualification), releases, active binding revisions (alerted: roll
          them back), spent holdouts (they stay spent). Reports stay readable. It is reviewed —
          cleared or confirmed — in
          <a routerLink="/research-studio/governance">Research governance</a>.
        </p>
        @if (canQuarantine()) {
          <div class="row" data-testid="rs-ops-snap-filters">
            <label class="col">
              Symbol
              <input
                class="input"
                type="text"
                maxlength="40"
                [ngModel]="snapSymbol()"
                (ngModelChange)="snapSymbol.set($event)"
                (keyup.enter)="loadSnapshots(1)"
                data-testid="rs-ops-snap-symbol"
              />
            </label>
            <label class="col">
              Content hash starts with
              <input
                class="input"
                type="text"
                maxlength="64"
                [ngModel]="snapHash()"
                (ngModelChange)="snapHash.set($event)"
                (keyup.enter)="loadSnapshots(1)"
                data-testid="rs-ops-snap-hash"
              />
            </label>
            <label class="col">
              Quarantine
              <select
                class="input"
                [ngModel]="snapQuarantined()"
                (ngModelChange)="snapQuarantined.set($event); loadSnapshots(1)"
                data-testid="rs-ops-snap-quarantined"
              >
                <option value="any">Any</option>
                <option value="clear">Not quarantined</option>
                <option value="held">Quarantined</option>
              </select>
            </label>
            <button
              type="button"
              class="btn btn-sm"
              data-testid="rs-ops-snap-search"
              (click)="loadSnapshots(1)"
            >
              Search
            </button>
          </div>
          <rk-state
            [panel]="snapshots()"
            emptyText="No dataset snapshot matches."
            (retry)="loadSnapshots()"
          />
          @if (snapshots().data; as page) {
            @if (page.data.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Dataset snapshots table"
              >
                <table class="rk-table" data-testid="rs-ops-snapshots">
                  <caption class="sr-only">
                    Dataset snapshots of the organisation, newest first
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Snapshot</th>
                      <th scope="col">Study · run</th>
                      <th scope="col">Data</th>
                      <th scope="col">Content</th>
                      <th scope="col" class="num">Runs reading it</th>
                      <th scope="col">Quarantine</th>
                      <th scope="col"><span class="sr-only">Pick</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of page.data; track r.snapshotId) {
                      <tr
                        [attr.data-testid]="'rs-ops-snap-' + r.snapshotId"
                        [class.picked]="+(snapshotId() ?? 0) === r.snapshotId"
                      >
                        <th scope="row">#{{ r.snapshotId }}</th>
                        <td>
                          <a
                            [routerLink]="['/research-studio', r.studyId]"
                            [queryParams]="{ run: r.runId }"
                            >{{ r.studyName || 'Study #' + r.studyId }} · run #{{ r.runId }}</a
                          >
                        </td>
                        <td class="small">
                          {{ r.symbol }} {{ r.timeframe }} ·
                          {{ r.decisionBars.toLocaleString('en-GB') }} bars ·
                          {{ stamp(r.firstBarUtc) }} → {{ stamp(r.lastBarUtc) }}
                        </td>
                        <td>
                          <code [attr.title]="r.contentHash">{{ r.contentHash.slice(0, 12) }}</code>
                        </td>
                        <td class="num">{{ r.runsWithSameContent }}</td>
                        <td>
                          @if (r.openQuarantineId !== null) {
                            <rk-chip
                              size="sm"
                              tone="bad"
                              [label]="'Quarantined #' + r.openQuarantineId"
                            />
                          } @else {
                            <span class="muted small">none</span>
                          }
                        </td>
                        <td class="act">
                          @if (r.openQuarantineId === null) {
                            <button
                              type="button"
                              class="btn btn-sm"
                              [attr.data-testid]="'rs-ops-snap-pick-' + r.snapshotId"
                              (click)="snapshotId.set(r.snapshotId)"
                            >
                              Pick
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <rk-pager
                [page]="page.pager.currentPage"
                [size]="page.pager.itemCountPerPage"
                [total]="page.pager.totalItemCount"
                noun="snapshots"
                label="Snapshot pages"
                testId="rs-ops-snap-pager"
                [busy]="snapshots().status === 'loading'"
                (pageChange)="loadSnapshots($event)"
              />
            }
          }
          <div class="row">
            <label class="col">
              Snapshot id
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="snapshotId()"
                (ngModelChange)="snapshotId.set($event)"
                aria-describedby="rs-ops-q-help"
                data-testid="rs-ops-q-snapshot"
              />
            </label>
            <label class="col">
              Cause
              <select
                class="input"
                [ngModel]="cause()"
                (ngModelChange)="cause.set($event)"
                data-testid="rs-ops-q-cause"
              >
                @for (c of causes; track c) {
                  <option [value]="c">{{ causeText[c] }}</option>
                }
              </select>
            </label>
            <button
              type="button"
              class="btn btn-sm btn-danger"
              [disabled]="!validSnapshot()"
              data-testid="rs-ops-q-open"
              (click)="ask({ kind: 'quarantine', snapshotId: +snapshotId()!, cause: cause() })"
            >
              Quarantine…
            </button>
          </div>
          <p id="rs-ops-q-help" class="muted small">
            Pick a snapshot above, or type an id (a run’s dataset shows it on the Data &amp; costs
            tab of a study).
          </p>
        } @else {
          <rk-state
            status="noPermission"
            [compact]="true"
            title="Quarantining needs a research manager"
            permission="studio.manage"
            why="a research manager who can read every affected study, in the active organisation"
          />
        }
        @if (quarantined(); as q) {
          <div class="notice notice--warn" role="status" data-testid="rs-ops-q-result">
            <p class="q-head">
              <strong>Quarantine #{{ q.quarantineId ?? q.id }}</strong> — snapshot #{{
                q.snapshotId
              }}
              {{ q.symbol }} {{ q.timeframe }} (content
              <code [attr.title]="q.contentHash">{{ q.contentHash.slice(0, 16) }}</code>), cause
              {{ q.cause }}.
            </p>
            <dl class="affected">
              <div>
                <dt>Studies</dt>
                <dd>
                  @for (id of q.affected.studyIds; track id; let last = $last) {
                    <a [routerLink]="['/research-studio', id]">Study #{{ id }}</a
                    >{{ last ? '' : ', ' }}
                  } @empty {
                    none
                  }
                </dd>
              </div>
              <div>
                <dt>Runs</dt>
                <dd>
                  @if (q.affected.runs?.length) {
                    @for (r of q.affected.runs!; track r.runId; let last = $last) {
                      <a
                        [routerLink]="['/research-studio', r.studyId]"
                        [queryParams]="{ run: r.runId }"
                        >#{{ r.runId }}</a
                      >{{ last ? '' : ', ' }}
                    }
                  } @else {
                    {{ list(q.affected.runIds) }}
                  }
                </dd>
              </div>
              <div>
                <dt>Trials</dt>
                <dd>{{ list(q.affected.trialIds) }}</dd>
              </div>
              <div>
                <dt>Releases</dt>
                <dd>
                  @if (q.affected.releases?.length) {
                    @for (r of q.affected.releases!; track r.releaseId; let last = $last) {
                      <a
                        [routerLink]="['/research-studio', r.studyId]"
                        [queryParams]="{ trial: r.trialId }"
                        >#{{ r.releaseId }}</a
                      >{{ last ? '' : ', ' }}
                    }
                  } @else {
                    {{ list(q.affected.releaseIds) }}
                  }
                </dd>
              </div>
              <div>
                <dt>Active binding revisions</dt>
                <dd [class.bad]="q.affected.activeBindingRevisionIds.length">
                  @if (q.affected.bindingRevisions?.length) {
                    @for (b of q.affected.bindingRevisions!; track b.revisionId; let last = $last) {
                      <a
                        routerLink="/research-studio/bindings"
                        [queryParams]="{ binding: b.bindingId }"
                        [attr.data-testid]="'rs-ops-q-binding-' + b.revisionId"
                        >#{{ b.revisionId }} (binding:{{ b.alias }} {{ b.phase }})</a
                      >{{ last ? '' : ', ' }}
                    }
                  } @else {
                    {{ list(q.affected.activeBindingRevisionIds) }}
                  }
                </dd>
              </div>
              <div>
                <dt>Spent holdouts</dt>
                <dd>{{ list(q.affected.spentHoldoutIds) }}</dd>
              </div>
              @if (q.quarantineRowIds?.length) {
                <div>
                  <dt>Quarantine rows opened</dt>
                  <dd>{{ list(q.quarantineRowIds!) }}</dd>
                </div>
              }
            </dl>
            @if (q.affected.activeBindingRevisionIds.length) {
              <p class="notice notice--bad small" data-testid="rs-ops-q-bindings">
                {{ q.affected.activeBindingRevisionIds.length }} active binding revision(s) serve a
                model built from this content.
                <a routerLink="/research-studio/bindings">Roll back in Model bindings →</a>
              </p>
            }
            <a routerLink="/research-studio/governance">Review it in Research governance →</a>
          </div>
        }
      </rk-section>

      @if (ops(); as o) {
        <div rkRail class="rail">
          <rk-section title="Related" [level]="3">
            <ul class="plain links">
              <li>
                <a routerLink="/research-studio/governance">Research governance</a> — review
                quarantines ({{ o.activeQuarantines }} active)
              </li>
              <li>
                <a routerLink="/research-studio/bindings">Model bindings</a> — roll back a
                quarantined revision
              </li>
              <li><a routerLink="/research-studio">Studies</a></li>
              <li>
                Runbook: <code>docs/runbooks/research-studio-operations.md</code> (engine
                repository)
              </li>
              @if (dashboardUrl) {
                <li>
                  <a [href]="dashboardUrl" target="_blank" rel="noopener noreferrer"
                    >Grafana dashboard ↗</a
                  >
                </li>
              } @else {
                <li class="muted small">
                  No Grafana dashboard is configured for this console
                  (<code>researchStudioDashboardUrl</code>).
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="What this means" [level]="3" testId="rs-ops-hints">
            <ul class="hints">
              @for (h of hints(); track $index) {
                <li>{{ h }}</li>
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance" [level]="3">
            <div class="prov">
              <rk-chip kind="fact" key="v" [label]="o.state.version" />
              <rk-chip
                kind="fact"
                key="changed"
                [label]="o.state.changedAtUtc ? stamp(o.state.changedAtUtc) : 'never'"
              />
              <rk-chip kind="fact" key="by" [label]="o.state.changedBy ?? 'not recorded'" />
              <rk-chip kind="fact" key="read" [label]="readAtText()" />
            </div>
          </rk-section>
        </div>
      }
    </rk-page-shell>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialog()?.title ?? ''"
      [message]="dialog()?.message ?? ''"
      [confirmLabel]="dialog()?.confirm ?? 'Confirm'"
      [tone]="dialog()?.tone ?? 'primary'"
      [word]="dialog()?.word ?? null"
      [initialFocus]="dialog()?.tone === 'danger' ? 'cancel' : 'reason'"
      [max]="reasonMax()"
      [problems]="dialogProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (pending()?.kind === 'notebooks' && $any(pending()).revokeActive) {
        <label class="row small">
          <input
            type="checkbox"
            [ngModel]="revokeAcknowledged()"
            (ngModelChange)="revokeAcknowledged.set($event)"
            data-testid="rs-ops-revoke-ack"
          />
          I understand every active notebook session in every organisation stops now and its kernel
          credential is revoked.
        </label>
      }
    </app-rs-reason-dialog>
  `,
  styles: [
    `
      .switches {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 10px;
      }
      .switch {
        display: flex;
        flex-direction: column;
        gap: 6px;
        align-items: flex-start;
        min-width: 0;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .switch__head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .switch h4 {
        margin: 0;
        font-size: 13px;
        font-weight: 650;
      }
      .switch p {
        margin: 0;
      }
      .last {
        margin: 8px 0 0;
      }
      .capbar {
        display: flex;
        gap: 1px;
        height: 12px;
        border-radius: 4px;
        overflow: hidden;
        background: var(--rk-hairline, var(--border));
      }
      .capbar__seg {
        flex-basis: 0;
        min-width: 0;
      }
      .capbar__seg--studio,
      .sw--studio {
        background: var(--rk-tone-info, var(--accent));
      }
      .capbar__seg--training,
      .sw--training {
        background: var(--text-tertiary);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
        margin: 6px 0 10px;
        color: var(--text-secondary);
      }
      .sw {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 3px;
        vertical-align: -1px;
      }
      .act {
        text-align: right;
        white-space: nowrap;
      }
      .nb-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-bottom: 8px;
      }
      .q-head {
        margin: 0 0 6px;
      }
      .affected {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
        gap: 6px 14px;
        margin: 0 0 8px;
      }
      .affected dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .affected dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .rail {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .links li,
      .hints li {
        margin: 0 0 6px;
        font-size: 12.5px;
      }
      .hints {
        margin: 0;
        padding-left: 16px;
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    `,
  ],
})
export class OpsPageComponent implements OnInit {
  private readonly api = inject(StudioOpsApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  readonly dashboardUrl = inject(RUNTIME_CONFIG).researchStudioDashboardUrl?.trim() || null;

  readonly state = signal<PanelState<StudioOperations>>(IDLE);
  readonly ops = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly headline = computed(() => {
    const o = this.ops();
    return o ? opsHeadline(o) : { tone: 'ok' as const, text: '' };
  });
  readonly capabilities = computed(() => capabilityList(this.ops()));
  readonly canManage = computed(() => this.auth.hasPermission('platform.research.manage'));
  readonly canQuarantine = computed(() => this.auth.hasPermission('studio.manage'));

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly revokeAcknowledged = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly notebookResult = signal<StudioNotebookResponse | null>(null);

  readonly snapshotId = signal<number | null>(null);
  readonly cause = signal<SnapshotQuarantineCause>('badData');
  readonly validSnapshot = computed(() => {
    const id = Number(this.snapshotId());
    return Number.isInteger(id) && id > 0;
  });
  readonly quarantined = signal<SnapshotQuarantine | null>(null);
  /** Engine `GET ops/snapshots` (studio.manage): the snapshots to pick from, newest first, paged by the engine. */
  readonly snapshots = signal<PanelState<PagedData<StudioSnapshotRow>>>(IDLE);
  readonly snapSymbol = signal('');
  readonly snapHash = signal('');
  readonly snapQuarantined = signal<'any' | 'clear' | 'held'>('clear');
  private snapPage = 1;
  readonly causes = SNAPSHOT_QUARANTINE_CAUSES;
  readonly causeText = CAUSE_TEXT;

  readonly slotSentence = slotSentence;
  readonly formatAge = formatAge;
  readonly capabilityLabel = capabilityLabel;
  readonly isKnownCapability = isKnownCapability;

  readonly reasonMax = computed(() => (this.pending()?.kind === 'quarantine' ? 1000 : 500));
  readonly dialogProblems = computed(() => {
    const p = this.pending();
    return p?.kind === 'notebooks' && p.revokeActive && !this.revokeAcknowledged()
      ? ['Tick the acknowledgement: revoking stops every active session now.']
      : [];
  });
  /** What the dialog says: the action as its title and confirm, tone by direction, the typed word if any. */
  readonly dialog = computed(() => {
    const p = this.pending();
    return p ? opsDialog(p, this.ops()?.state) : null;
  });

  /** When the shown state was read (the last successful poll), and why the last poll failed (stale bar). */
  readonly readAt = signal<string | null>(null);
  readonly pollError = signal<string | null>(null);
  readonly readAtText = computed(() => utcStamp(this.readAt()));
  readonly stamp = (iso: string | null | undefined) => utcStamp(iso);

  /** One switch's own last change, as the engine recorded it (`state.switches`, engine 2026-12-23). */
  switchChangeText(o: StudioOperations, key: string): string {
    const c = o.state.switches?.[key];
    if (!c) return 'Last change of this switch: not sent by the engine.';
    if (!c.changedAtUtc) return 'Not changed since per-switch history began.';
    return (
      `Changed ${utcStamp(c.changedAtUtc)} by ${c.changedBy ?? 'unknown'}` +
      (c.reason ? ` — “${c.reason}”` : '')
    );
  }

  readonly headlineState = computed<RkState>(() => {
    const o = this.ops();
    if (!o) return { tone: 'neutral', label: 'unknown' };
    const h = opsHeadline(o);
    return { tone: h.tone, label: opsHeadlineLabel(o), hint: h.text };
  });
  readonly hints = computed(() => {
    const o = this.ops();
    return o ? opsHints(o) : [];
  });
  readonly disabledCount = computed(() => this.ops()?.state.disabledCapabilities.length ?? 0);

  readonly kpis = computed<RkKpi[]>(() => {
    const o = this.ops();
    if (!o) return [];
    const st = o.state;
    return [
      {
        label: 'Run admissions',
        value: st.admissionsPaused ? 'Paused' : 'Open',
        caption: st.admissionsPaused ? 'requests deferred, retryable' : 'requests admitted',
        tone: st.admissionsPaused ? 'bad' : 'ok',
      },
      {
        label: 'Batch work',
        value: st.batchPaused ? 'Paused' : 'Running',
        caption: st.batchPaused ? 'nothing new claimed' : 'queued runs claimed',
        tone: st.batchPaused ? 'bad' : 'ok',
      },
      {
        label: 'Queued runs',
        value: o.queuedRuns,
        unit: 'runs',
        caption:
          o.oldestQueuedSeconds == null
            ? 'oldest queued: none waiting'
            : `oldest queued ${formatAge(o.oldestQueuedSeconds)}`,
        testId: 'rs-ops-queued',
      },
      { label: 'Running runs', value: o.runningRuns, unit: 'runs', caption: 'platform-wide' },
      {
        label: 'Studio slots now',
        value: o.studioSlotLimitNow,
        unit: `of ${num(o.computeBudgetSlots)} slots`,
        caption: `${o.reservedTrainingSlots} reserved for training · ${o.runningPlatformTraining} training run(s) now`,
        tone: o.studioSlotLimitNow === 0 ? 'warn' : undefined,
      },
      {
        label: 'Active notebooks',
        value: o.activeNotebooks,
        unit: 'sessions',
        caption: st.notebookAdmissionDisabled ? 'admission disabled' : 'admission open',
      },
      {
        label: 'Active quarantines',
        value: o.activeQuarantines,
        unit: 'quarantines',
        caption: 'reviewed in Research governance',
        tone: o.activeQuarantines > 0 ? 'warn' : undefined,
      },
    ];
  });

  readonly capacityFacts = computed<RkFact[]>(() => {
    const o = this.ops();
    if (!o) return [];
    return [
      {
        label: 'Compute slots (shared)',
        value: o.computeBudgetSlots,
        unit: 'slots',
        hint: 'Shared by Research Studio and platform ML training.',
      },
      {
        label: 'Reserved for training',
        value: o.reservedTrainingSlots,
        unit: 'slots',
        hint: 'Always kept for platform ML training.',
      },
      {
        label: 'Platform training now',
        value: o.runningPlatformTraining,
        unit: 'runs',
      },
      {
        label: 'Studio may hold now',
        value: o.studioSlotLimitNow,
        unit: 'slots',
        aside: `of ${num(o.computeBudgetSlots)}`,
      },
      { label: 'Running runs', value: o.runningRuns, unit: 'runs' },
      { label: 'Queued runs', value: o.queuedRuns, unit: 'runs' },
      {
        label: 'Oldest queued',
        value: o.oldestQueuedSeconds == null ? null : formatAge(o.oldestQueuedSeconds),
        empty: 'nothing queued',
      },
      {
        label: 'Active quarantines',
        value: o.activeQuarantines,
        unit: 'quarantines',
        route: '/research-studio/governance',
      },
    ];
  });

  /** The Studio's share of the slot bar, clamped to the budget. */
  studioShare(o: StudioOperations): number {
    return Math.max(0, Math.min(o.computeBudgetSlots, o.studioSlotLimitNow));
  }

  notebookFacts(r: StudioNotebookResponse): RkFact[] {
    return [
      { label: 'Sessions stopped', value: r.sessionsStopped, unit: 'sessions' },
      { label: 'Kernel credentials revoked', value: r.tokensRevoked, unit: 'credentials' },
      {
        label: 'Organisations affected',
        value: r.affectedTenants.length,
        unit: 'organisations',
        aside: r.affectedTenants.length ? `ids ${r.affectedTenants.join(', ')}` : undefined,
      },
    ];
  }

  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.load();
    if (this.canQuarantine()) this.loadSnapshots(1);
    this.timer = setInterval(() => {
      if (!document.hidden && !this.pending() && !this.loading()) this.load(true);
    }, POLL_MS);
    this.destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
    });
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.ops())
      this.state.set(this.ops() ? { ...this.state(), status: 'ready' } : LOADING);
    this.api.operations().subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The operations state could not be read.');
        // A refresh that fails keeps the last state and says so in the stale bar (never blanks the page).
        if (s.status !== 'ready' && this.ops()) {
          this.pollError.set(s.message ?? 'unknown error');
          return;
        }
        if (s.status === 'ready') {
          // The engine's read time (2026-12-23), not this console's clock.
          this.readAt.set(s.data?.computedAtUtc ?? null);
          this.pollError.set(null);
        }
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const s = failureState<StudioOperations>(e, 'The operations state could not be read.');
        if (this.ops()) {
          this.pollError.set(s.message ?? 'unknown error');
          return;
        }
        this.state.set(s);
      },
    });
  }

  /** Reads a page of the organisation's dataset snapshots with the current filters. */
  loadSnapshots(page = this.snapPage): void {
    this.snapPage = page;
    const held = this.snapQuarantined();
    this.snapshots.set(
      this.snapshots().data ? { ...this.snapshots(), status: 'loading' } : LOADING,
    );
    this.api
      .snapshots({
        symbol: this.snapSymbol().trim() || null,
        contentHash: this.snapHash().trim() || null,
        quarantined: held === 'any' ? null : held === 'held',
        currentPage: page,
        itemCountPerPage: 10,
      })
      .subscribe({
        next: (r) =>
          this.snapshots.set(
            envelopeState(r, 'The dataset snapshots could not be read.', (d) => !d.data.length),
          ),
        error: (e: unknown) =>
          this.snapshots.set(
            failureState<PagedData<StudioSnapshotRow>>(
              e,
              'The dataset snapshots could not be read.',
            ),
          ),
      });
  }

  ask(p: Pending): void {
    this.dialogError.set(null);
    this.revokeAcknowledged.set(false);
    this.pending.set(p);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  list(ids: readonly number[]): string {
    return ids.length ? ids.map((x) => `#${x}`).join(', ') : 'none';
  }

  effectOf(c: string): string {
    return isKnownCapability(c)
      ? CAPABILITY_EFFECT[c]
      : 'Engine capability (no description in this console).';
  }

  send(reason: string): void {
    const p = this.pending();
    const o = this.ops();
    if (!p) return;
    const version = o?.state.version ?? 0;
    this.busy.set(true);
    this.dialogError.set(null);
    let call: Observable<ResponseData<unknown>>;
    switch (p.kind) {
      case 'admissions':
        call = this.api.setAdmissions({
          admissionsPaused: p.admissionsPaused,
          batchPaused: p.batchPaused,
          expectedVersion: version,
          reason,
        });
        break;
      case 'capability':
        call = this.api.setCapability({
          capability: p.capability,
          disabled: p.disabled,
          expectedVersion: version,
          reason,
        });
        break;
      case 'notebooks':
        call = this.api.setNotebooks({
          admissionDisabled: p.admissionDisabled,
          revokeActive: p.revokeActive,
          expectedVersion: version,
          reason,
        });
        break;
      case 'quarantine':
        call = this.api.quarantineSnapshot({ snapshotId: p.snapshotId, cause: p.cause, reason });
        break;
    }
    call.subscribe({
      next: (r) => this.answered(p, r),
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e, 'The change was refused.').message);
      },
    });
  }

  private answered(p: Pending, r: ResponseData<unknown>): void {
    this.busy.set(false);
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.pending.set(null);
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return;
    }
    if (!r.status) {
      const msg = r.message ?? 'The change was refused.';
      if (p.kind !== 'quarantine' && isStaleVersion(msg)) {
        this.pending.set(null);
        this.notice.set({
          tone: 'warn',
          text: `Someone changed the switches since this page loaded (${msg}). They were reloaded — check them and try again.`,
        });
        this.load();
        return;
      }
      this.dialogError.set(msg);
      return;
    }
    this.pending.set(null);
    if (p.kind === 'quarantine') {
      this.quarantined.set(r.data as SnapshotQuarantine);
      this.notice.set({ tone: 'warn', text: r.message ?? 'Quarantined.' });
      this.loadSnapshots();
    } else {
      if (p.kind === 'notebooks') this.notebookResult.set(r.data as StudioNotebookResponse);
      this.notice.set({ tone: 'ok', text: r.message ?? 'Applied.' });
    }
    this.load();
  }
}
