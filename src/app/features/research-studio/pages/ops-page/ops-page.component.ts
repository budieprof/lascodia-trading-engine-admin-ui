import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { ResponseData } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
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
  opsHeadline,
  slotSentence,
} from '../../model/ops-logic';
import { StudioOpsApiService } from '../../services/studio-ops-api.service';
import {
  SNAPSHOT_QUARANTINE_CAUSES,
  type SnapshotQuarantine,
  type SnapshotQuarantineCause,
  type StudioCapability,
  type StudioNotebookResponse,
  type StudioOperations,
} from '../../types/ops.types';

const POLL_MS = 20_000;

type Pending =
  | { kind: 'admissions'; admissionsPaused: boolean; batchPaused: boolean }
  | { kind: 'capability'; capability: StudioCapability; disabled: boolean }
  | { kind: 'notebooks'; admissionDisabled: boolean; revokeActive: boolean }
  | { kind: 'quarantine'; snapshotId: number; cause: SnapshotQuarantineCause };

const CAUSE_TEXT: Record<SnapshotQuarantineCause, string> = {
  badData: 'Bad dataset (wrong or corrupt candles)',
  leakage: 'Leakage (data available before it could have been)',
  contaminatedHoldout: 'Contaminated holdout',
};

/**
 * Research Studio operations (W10, plan §12; runbook `docs/runbooks/research-studio-operations.md` in the engine repo):
 * the platform kill switch for run admissions and batch work, per-capability switches, the notebook isolation response
 * and the organisation's dataset-snapshot quarantine. Every change carries the state's `expectedVersion` and a reason and
 * is audited; a stale version reloads the switches and says so. Never one click: every change goes through the reason
 * dialog. Reads are never gated by these switches, and `ops/*` itself is never gated (a switch is always undoable).
 */
@Component({
  selector: 'app-ops-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <app-page-header
      title="Studio operations"
      subtitle="Platform switches for Research Studio — admissions, batch work, capabilities, notebooks, dataset quarantine"
    >
      <div class="row">
        @if (dashboardUrl) {
          <a
            class="btn"
            [href]="dashboardUrl"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="rs-ops-grafana"
          >
            Grafana dashboard ↗
          </a>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
    </app-page-header>

    <p class="muted small">
      Runbook: <code>docs/runbooks/research-studio-operations.md</code> (engine repository).
      Switches apply to every organisation; reads of studies and results are never blocked.
      @if (!dashboardUrl) {
        No Grafana dashboard link is configured for this console
        (<code>researchStudioDashboardUrl</code>).
      }
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class.notice--ok]="n.tone === 'ok'"
        [class.notice--warn]="n.tone === 'warn'"
        [class.notice--bad]="n.tone === 'bad'"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="rs-ops-notice"
      >
        {{ n.text }}
        <button type="button" class="btn btn-sm" (click)="notice.set(null)" aria-label="Dismiss">
          ×
        </button>
      </p>
    }

    <app-rs-panel-state
      [state]="state()"
      emptyText="The engine returned no operations state."
      (retry)="load()"
    />

    @if (ops(); as o) {
      <section class="panel" aria-labelledby="rs-ops-state" data-testid="rs-ops-state">
        <div class="panel__head">
          <h3 id="rs-ops-state">State</h3>
          <span class="badge" [class]="'badge ' + headline().tone">{{ headline().text }}</span>
        </div>
        <dl class="kv">
          <dt>Run admissions</dt>
          <dd [class.bad]="o.state.admissionsPaused" data-testid="rs-ops-admissions">
            {{
              o.state.admissionsPaused
                ? 'Paused — new run requests are deferred (retryable -429)'
                : 'Open'
            }}
          </dd>
          <dt>Batch work</dt>
          <dd [class.bad]="o.state.batchPaused" data-testid="rs-ops-batch">
            {{
              o.state.batchPaused ? 'Paused — nothing new is claimed, no release builds' : 'Running'
            }}
          </dd>
          <dt>Notebook admission</dt>
          <dd [class.bad]="o.state.notebookAdmissionDisabled">
            {{ o.state.notebookAdmissionDisabled ? 'Disabled' : 'Open' }}
          </dd>
          <dt>Disabled capabilities</dt>
          <dd>
            {{
              o.state.disabledCapabilities.length ? o.state.disabledCapabilities.join(', ') : 'none'
            }}
          </dd>
          <dt>Last change</dt>
          <dd>
            @if (o.state.changedAtUtc) {
              {{ o.state.changedAtUtc | date: 'd MMM y, HH:mm:ss' }} by
              {{ o.state.changedBy ?? 'unknown' }}
              @if (o.state.reason) {
                — “{{ o.state.reason }}”
              }
            } @else {
              never changed
            }
          </dd>
          <dt>Version</dt>
          <dd>{{ o.state.version }}</dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="rs-ops-cap">
        <h3 id="rs-ops-cap">Capacity and queue</h3>
        <p>{{ slotSentence(o) }}</p>
        <div class="tbl-wrap">
          <table class="tbl">
            <caption class="sr-only">
              Queue and capacity
            </caption>
            <tbody>
              <tr>
                <th scope="row">Queued runs</th>
                <td data-testid="rs-ops-queued">{{ o.queuedRuns }}</td>
              </tr>
              <tr>
                <th scope="row">Running runs</th>
                <td>{{ o.runningRuns }}</td>
              </tr>
              <tr>
                <th scope="row">Oldest queued</th>
                <td>{{ formatAge(o.oldestQueuedSeconds) }}</td>
              </tr>
              <tr>
                <th scope="row">Active notebooks</th>
                <td>{{ o.activeNotebooks }}</td>
              </tr>
              <tr>
                <th scope="row">Active quarantines</th>
                <td>{{ o.activeQuarantines }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      @if (canManage()) {
        <section class="panel" aria-labelledby="rs-ops-kill">
          <h3 id="rs-ops-kill">Kill switch</h3>
          <p class="muted small">
            Pausing admissions defers new run requests (the person sees a retryable request with an
            id; the same request queues later). Pausing batch work stops claiming queued runs and
            building releases. In both cases running work drains, committed work is kept and serving
            (scores, bindings) continues.
          </p>
          <div class="row">
            <button
              type="button"
              class="btn btn-lg"
              [class.btn-danger]="!o.state.admissionsPaused"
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
            <button
              type="button"
              class="btn btn-lg"
              [class.btn-danger]="!o.state.batchPaused"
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
            @if (!o.state.admissionsPaused || !o.state.batchPaused) {
              <button
                type="button"
                class="btn btn-lg btn-danger"
                data-testid="rs-ops-pause-all"
                (click)="ask({ kind: 'admissions', admissionsPaused: true, batchPaused: true })"
              >
                Pause both…
              </button>
            }
          </div>
        </section>

        <section class="panel" aria-labelledby="rs-ops-caps">
          <h3 id="rs-ops-caps">Capabilities</h3>
          <p class="muted small">
            A disabled capability refuses its writes with HTTP 503 (“disabled by a platform
            operator”); reads, operations and usability routes are never gated.
          </p>
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Studio capabilities
              </caption>
              <thead>
                <tr>
                  <th scope="col">Capability</th>
                  <th scope="col">State</th>
                  <th scope="col">Blocks</th>
                  <th scope="col"><span class="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                @for (c of capabilities(); track c) {
                  @let off = o.state.disabledCapabilities.includes(c);
                  <tr [attr.data-testid]="'rs-ops-cap-' + c">
                    <th scope="row">{{ capabilityLabel(c) }}</th>
                    <td [class.bad]="off">{{ off ? 'Disabled' : 'Enabled' }}</td>
                    <td class="small">{{ effectOf(c) }}</td>
                    <td>
                      @if (isKnownCapability(c)) {
                        <button
                          type="button"
                          class="btn btn-sm"
                          [class.btn-danger]="!off"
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
        </section>

        <section class="panel" aria-labelledby="rs-ops-nb">
          <h3 id="rs-ops-nb">Notebook isolation</h3>
          <p class="muted small">
            The response to a suspected kernel escape or a leaked credential: stop admitting
            notebook sessions and, if needed, stop every active session and revoke its kernel
            credential now (each organisation’s history records it).
          </p>
          <div class="row">
            @if (o.state.notebookAdmissionDisabled) {
              <button
                type="button"
                class="btn btn-lg"
                data-testid="rs-ops-nb-enable"
                (click)="ask({ kind: 'notebooks', admissionDisabled: false, revokeActive: false })"
              >
                Re-enable notebook admission…
              </button>
            } @else {
              <button
                type="button"
                class="btn btn-lg btn-danger"
                data-testid="rs-ops-nb-disable"
                (click)="ask({ kind: 'notebooks', admissionDisabled: true, revokeActive: false })"
              >
                Disable admission…
              </button>
            }
            <button
              type="button"
              class="btn btn-lg btn-danger"
              data-testid="rs-ops-nb-revoke"
              (click)="ask({ kind: 'notebooks', admissionDisabled: true, revokeActive: true })"
            >
              Disable and revoke all active…
            </button>
          </div>
          @if (notebookResult(); as r) {
            <p class="notice notice--warn" role="status" data-testid="rs-ops-nb-result">
              {{ r.sessionsStopped }} session(s) stopped, {{ r.tokensRevoked }} kernel credential(s)
              revoked
              @if (r.affectedTenants.length) {
                across {{ r.affectedTenants.length }} organisation(s) (ids
                {{ r.affectedTenants.join(', ') }})
              }
              .
            </p>
          }
        </section>
      } @else {
        <p class="notice notice--warn" role="status">
          Changing these switches needs <code>platform.research.manage</code>.
        </p>
      }
    }

    <section class="panel" aria-labelledby="rs-ops-q">
      <h3 id="rs-ops-q">Quarantine a dataset snapshot</h3>
      <p class="muted small">
        The bad-dataset / leakage / contaminated-holdout response, in the active organisation:
        quarantines the snapshot’s CONTENT and everything derived from it — runs, trials (no reuse,
        no release or qualification), releases, active binding revisions (alerted: roll them back),
        spent holdouts (they stay spent). Reports stay readable. It is reviewed — cleared or
        confirmed — in <a routerLink="/research-studio/governance">Research governance</a>.
      </p>
      @if (canQuarantine()) {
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
              data-testid="rs-ops-q-snapshot"
            />
          </label>
          <label class="col">
            Cause
            <select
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
            class="btn btn-danger"
            [disabled]="!validSnapshot()"
            data-testid="rs-ops-q-open"
            (click)="ask({ kind: 'quarantine', snapshotId: +snapshotId()!, cause: cause() })"
          >
            Quarantine…
          </button>
        </div>
        <p class="muted small">
          Snapshot ids are shown in a run’s dataset (Data &amp; costs tab of a study).
        </p>
      } @else {
        <p class="muted">
          Quarantining a snapshot needs <code>studio.manage</code> (a research manager who can read
          every affected study) in the active organisation.
        </p>
      }
      @if (quarantined(); as q) {
        <div class="notice notice--warn" role="status" data-testid="rs-ops-q-result">
          <strong>Quarantine #{{ q.quarantineId ?? q.id }}</strong> — snapshot #{{ q.snapshotId }}
          {{ q.symbol }} {{ q.timeframe }} (content <code>{{ q.contentHash.slice(0, 16) }}</code
          >), cause {{ q.cause }}.
          <ul class="plain small">
            <li>Studies: {{ list(q.affected.studyIds) }}</li>
            <li>Runs: {{ list(q.affected.runIds) }}</li>
            <li>Trials: {{ list(q.affected.trialIds) }}</li>
            <li>Releases: {{ list(q.affected.releaseIds) }}</li>
            <li [class.bad]="q.affected.activeBindingRevisionIds.length">
              Active binding revisions: {{ list(q.affected.activeBindingRevisionIds) }}
              @if (q.affected.activeBindingRevisionIds.length) {
                — roll these bindings back (Model bindings).
              }
            </li>
            <li>Spent holdouts: {{ list(q.affected.spentHoldoutIds) }}</li>
            @if (q.quarantineRowIds?.length) {
              <li>Quarantine rows opened: {{ list(q.quarantineRowIds!) }}</li>
            }
          </ul>
          <a routerLink="/research-studio/governance">Review it in Research governance →</a>
        </div>
      }
    </section>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      tone="danger"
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
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    switch (p.kind) {
      case 'admissions':
        return `Set admissions ${p.admissionsPaused ? 'PAUSED' : 'open'}, batch ${p.batchPaused ? 'PAUSED' : 'running'}`;
      case 'capability':
        return `${p.disabled ? 'Disable' : 'Enable'} ${capabilityLabel(p.capability)}`;
      case 'notebooks':
        return p.revokeActive
          ? 'Disable notebook admission and revoke every active session'
          : `${p.admissionDisabled ? 'Disable' : 'Re-enable'} notebook admission`;
      case 'quarantine':
        return `Quarantine dataset snapshot #${p.snapshotId}`;
    }
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    switch (p.kind) {
      case 'admissions':
        return 'Applies to every organisation at once. Running work drains, committed work is kept and serving continues.';
      case 'capability':
        return p.disabled
          ? `Writes of “${p.capability}” will answer 503 for everyone: ${CAPABILITY_EFFECT[p.capability]} Reads keep working.`
          : `Writes of “${p.capability}” are accepted again.`;
      case 'notebooks':
        return p.revokeActive
          ? 'New notebook requests are refused, every active session is stopped and its kernel token revoked NOW, in every organisation.'
          : p.admissionDisabled
            ? 'New notebook requests and launcher claims are refused; running sessions continue until they end.'
            : 'Notebook requests are admitted again.';
      case 'quarantine':
        return `${CAUSE_TEXT[p.cause]}. Every run, trial, release, active binding revision and spent holdout derived from this content is recorded and blocked from reuse, release and qualification until reviewed.`;
    }
  });
  readonly dialogConfirm = computed(() => {
    const p = this.pending();
    return p?.kind === 'quarantine'
      ? 'Quarantine'
      : p?.kind === 'notebooks' && p.revokeActive
        ? 'Revoke now'
        : 'Apply';
  });

  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.load();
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
        // A quiet poll that fails keeps the last state and says so (never blanks the page).
        if (quiet && s.status !== 'ready' && this.ops()) {
          this.notice.set({
            tone: 'warn',
            text: `Refresh failed: ${s.message ?? 'unknown error'} (showing the last state).`,
          });
          return;
        }
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const s = failureState<StudioOperations>(e, 'The operations state could not be read.');
        if (quiet && this.ops()) {
          this.notice.set({
            tone: 'warn',
            text: `Refresh failed: ${s.message} (showing the last state).`,
          });
          return;
        }
        this.state.set(s);
      },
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
    } else {
      if (p.kind === 'notebooks') this.notebookResult.set(r.data as StudioNotebookResponse);
      this.notice.set({ tone: 'ok', text: r.message ?? 'Applied.' });
    }
    this.load();
  }
}
