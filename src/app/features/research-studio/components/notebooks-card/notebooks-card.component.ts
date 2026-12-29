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

import { errorText } from '@features/iam/iam.logic';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import {
  canOpenNotebook,
  canStopNotebook,
  isNotebookSettling,
  isNotebooksDisabled,
  notebookTone,
  parseNotebookMinutes,
} from '../../research-studio.logic';
import type { NotebookSession, RequestedNotebook } from '../../research-studio.types';
import { NotebookTokenComponent } from '../notebook-token/notebook-token.component';
import { type QuotaGate, quotaBlocker, quotaMeters } from '../../model/notebook-logic';
import { NotebookQuotaGateComponent } from '../notebook-quota-gate/notebook-quota-gate.component';
import { type ConfirmCopy, notebookConfirm } from '../../model/editor-confirm';
import { failureState } from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type { NotebookQuota } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';

const POLL_MS = 5000;

/**
 * The signed-in person's managed notebooks (S9, `studio.notebook`): an isolated Python kernel whose only credential is
 * a token of theirs limited to studio.read + studio.run. The access token of a new session is shown once. When the
 * server runs no notebook launcher the engine refuses with a sentence — shown as information, not as an error.
 * The parent gates this card on `studio.notebook`.
 */
@Component({
  selector: 'app-notebooks-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    NotebookTokenComponent,
    ConfirmDialogComponent,
    NotebookQuotaGateComponent,
  ],
  template: `
    <!-- Starting a session uses quota: asks first (review 2026-12-16). -->
    <app-confirm-dialog
      [open]="!!confirmStart()"
      [title]="confirmStart()?.title ?? ''"
      [message]="confirmStart()?.message ?? ''"
      [confirmLabel]="confirmStart()?.confirmLabel ?? 'Start'"
      [confirmDisabled]="!startGate()?.canConfirm"
      (confirm)="startConfirmed()"
      (cancelled)="confirmStart.set(null)"
    >
      @if (confirmStart(); as c) {
        <ul class="confirm-details">
          @for (d of c.details; track $index) {
            <li>{{ d }}</li>
          }
        </ul>
        <!-- Re-review B3: the quota is read before the session can be confirmed. -->
        <app-rs-notebook-quota-gate (changed)="onStartGate($event)" />
      }
    </app-confirm-dialog>
    <section class="card p-4 mb-4 nb" aria-label="Notebooks">
      <header class="nb__head">
        <h3>Notebooks</h3>
        <div class="flex gap-2 items-end">
          <label class="flex flex-col text-sm">
            Lifetime (minutes, optional)
            <input
              class="input mins"
              type="number"
              min="10"
              step="1"
              [(ngModel)]="minutes"
              placeholder="server maximum"
            />
          </label>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="starting()"
            (click)="start()"
            data-testid="rs-nb-start"
          >
            {{ starting() ? 'Starting…' : 'Start notebook…' }}
          </button>
          <button type="button" class="btn" [disabled]="loading()" (click)="load(); loadQuota()">
            Refresh
          </button>
        </div>
      </header>
      <p class="muted text-sm">
        An isolated Python kernel with the Research Studio client. Its only credential is a token of
        yours limited to reading studies and running research; it expires with the session.
      </p>
      @if (quota(); as q) {
        <p class="text-sm" data-testid="rs-nb-card-quota">
          Organisation quota:
          @for (m of quotaMeters(q); track m.id) {
            <span [class]="'q q--' + m.tone">{{ m.label }} {{ m.text }}</span
            >{{ $last ? '' : ' · ' }}
          }
          @if (quotaBlocker(q); as b) {
            <br /><span class="q q--bad">{{ b }}</span>
          }
        </p>
      } @else if (quotaError()) {
        <p class="muted text-sm">Quota unavailable: {{ quotaError() }}</p>
      }

      @if (info(); as i) {
        <p class="info text-sm" role="status">{{ i }}</p>
      }
      @if (error(); as e) {
        <p class="error text-sm" role="alert">{{ e }}</p>
      }
      @if (issued(); as n) {
        <app-notebook-token [notebook]="n" (dismissed)="issued.set(null)" />
      }

      @if (sessions().length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Notebook sessions">
          <table class="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Status</th>
                <th>Study</th>
                <th>Requested</th>
                <th>Expires</th>
                <th>URL</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (s of sessions(); track s.id) {
                <tr>
                  <td>#{{ s.id }}</td>
                  <td>
                    <span [class]="'chip chip--' + tone(s.status)">{{ s.status }}</span>
                    @if (s.stopReason) {
                      <div class="muted small">{{ s.stopReason }}</div>
                    }
                  </td>
                  <td>{{ s.researchStudyId ? '#' + s.researchStudyId : '—' }}</td>
                  <td>{{ s.requestedAtUtc | rsUtc: 'd MMM, HH:mm' }}</td>
                  <td>{{ s.expiresAtUtc | rsUtc: 'd MMM, HH:mm' }}</td>
                  <td>
                    @if (canOpen(s)) {
                      <a [href]="s.url" target="_blank" rel="noopener noreferrer">{{ s.url }}</a>
                      <div class="muted small">
                        add <code>?token=</code> with the access token shown at the start
                      </div>
                    } @else {
                      <span class="muted">—</span>
                    }
                  </td>
                  <td>
                    @if (canStop(s.status)) {
                      <button
                        type="button"
                        class="link"
                        [disabled]="stopping() === s.id"
                        (click)="stop(s)"
                      >
                        Stop
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (loaded()) {
        <p class="muted text-sm">No notebook sessions yet.</p>
      }
    </section>
  `,
  styles: [
    `
      .q--warn {
        color: var(--warning, #b26a00);
      }
      .q--bad {
        color: var(--loss, #d33);
      }
      .nb {
        border: 1px solid var(--border);
        border-radius: 10px;
      }
      .nb__head {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }
      .nb__head h3 {
        font-size: 1rem;
        font-weight: 600;
        margin: 0;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 8px;
        background: transparent;
      }
      .mins {
        width: 140px;
      }
      .confirm-details {
        margin: 8px 0 0;
        padding-left: 18px;
        font-size: 0.85rem;
        color: var(--text-secondary);
        display: grid;
        gap: 4px;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.76rem;
      }
      .error {
        color: var(--loss);
      }
      .info {
        border-left: 3px solid var(--border);
        padding: 4px 8px;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.82rem;
        margin-top: 6px;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
        vertical-align: top;
      }
      .tbl a {
        word-break: break-all;
      }
      .chip {
        display: inline-block;
        padding: 1px 8px;
        border-radius: 999px;
        font-size: 0.75rem;
        border: 1px solid var(--border);
      }
      .chip--ok {
        color: var(--profit);
        border-color: var(--profit);
      }
      .chip--pending {
        color: var(--warning, #c90);
        border-color: var(--warning, #c90);
      }
      .chip--bad {
        color: var(--loss);
        border-color: var(--loss);
      }
      .chip--ended {
        color: var(--text-tertiary);
      }
      .link {
        background: none;
        border: 0;
        color: var(--accent);
        cursor: pointer;
        padding: 0;
      }
    `,
  ],
})
export class NotebooksCardComponent implements OnInit {
  private readonly api = inject(ResearchStudioApiService);
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly destroyRef = inject(DestroyRef);

  /** W9: the organisation's notebook quota (sessions, CPU-minutes this month, storage). */
  readonly quota = signal<NotebookQuota | null>(null);
  readonly quotaError = signal<string | null>(null);
  readonly quotaMeters = quotaMeters;
  readonly quotaBlocker = quotaBlocker;

  readonly sessions = signal<NotebookSession[]>([]);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly starting = signal(false);
  readonly stopping = signal<number | null>(null);
  readonly issued = signal<RequestedNotebook | null>(null);
  readonly info = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly settling = computed(() => this.sessions().some((s) => isNotebookSettling(s.status)));
  minutes: string | number | null = null;

  readonly tone = notebookTone;
  readonly canStop = canStopNotebook;
  readonly canOpen = canOpenNotebook;

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.load();
    this.loadQuota();
    this.destroyRef.onDestroy(() => this.stopPolling());
  }

  loadQuota(): void {
    this.gov.notebookQuota().subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.quota.set(r.data);
          this.quotaError.set(null);
        } else this.quotaError.set(r.message ?? 'not available');
      },
      error: (e: unknown) => this.quotaError.set(failureState(e, 'not available').message),
    });
  }

  load(): void {
    this.loading.set(true);
    this.api.myNotebooks().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.loaded.set(true);
        if (r.status) this.sessions.set(r.data ?? []);
        else this.error.set(r.message ?? 'Your notebooks could not be loaded.');
        this.syncPolling();
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.loaded.set(true);
        this.error.set(errorText(e, 'Your notebooks could not be loaded.'));
        this.syncPolling();
      },
    });
  }

  /** The question before a session starts (null: closed). */
  readonly confirmStart = signal<ConfirmCopy | null>(null);
  private pendingMinutes: number | null = null;
  /** Re-review B3: the quota read inside the confirmation; confirm only when it allows a session. */
  readonly startGate = signal<QuotaGate | null>(null);

  onStartGate(g: QuotaGate): void {
    this.startGate.set(g);
    // The card's own quota line follows what the confirmation just read.
    if (g.kind === 'ok' || g.kind === 'blocked') {
      this.quota.set(g.quota);
      this.quotaError.set(null);
    }
  }

  start(): void {
    const m = parseNotebookMinutes(this.minutes);
    if (!m.ok) {
      this.error.set(
        'Lifetime must be a whole number of minutes (or blank for the server maximum).',
      );
      return;
    }
    this.pendingMinutes = m.minutes;
    this.startGate.set(null);
    this.confirmStart.set(notebookConfirm(null, m.minutes));
  }

  startConfirmed(): void {
    if (!this.startGate()?.canConfirm) return;
    this.confirmStart.set(null);
    const minutes = this.pendingMinutes;
    this.starting.set(true);
    this.error.set(null);
    this.info.set(null);
    this.api.requestNotebook(minutes == null ? {} : { minutes }).subscribe({
      next: (r) => {
        this.starting.set(false);
        if (r.status && r.data) {
          this.issued.set(r.data);
          this.load();
        } else this.refused(r.message ?? null);
      },
      error: (e: unknown) => {
        this.starting.set(false);
        this.refused(errorText(e, 'The notebook was not started.'));
      },
    });
  }

  stop(s: NotebookSession): void {
    if (!canStopNotebook(s.status)) return;
    this.stopping.set(s.id);
    this.error.set(null);
    this.api.stopNotebook(s.id).subscribe({
      next: (r) => {
        this.stopping.set(null);
        if (!r.status) this.error.set(r.message ?? `Notebook #${s.id} was not stopped.`);
        this.load();
      },
      error: (e: unknown) => {
        this.stopping.set(null);
        this.error.set(errorText(e, `Notebook #${s.id} was not stopped.`));
        this.load();
      },
    });
  }

  /** Notebooks switched off on the server is a state to explain; anything else is an error. */
  private refused(message: string | null): void {
    if (isNotebooksDisabled(message)) this.info.set(message);
    else this.error.set(message ?? 'The notebook was not started.');
  }

  private syncPolling(): void {
    if (this.settling()) this.startPolling();
    else this.stopPolling();
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (document.hidden) return;
      this.load();
    }, POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }
}
