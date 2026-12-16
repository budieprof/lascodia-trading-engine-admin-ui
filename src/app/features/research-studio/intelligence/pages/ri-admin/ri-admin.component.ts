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
import type { Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { ResponseData } from '@core/api/api.types';
import { HOUSE_TENANT_ID } from '@core/storage/app-storage';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiTypedConfirmComponent } from '../../components/ri-typed-confirm/ri-typed-confirm.component';
import { isVersionConflict, levelLabel, typedMatches } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService, RiMemoryApiService } from '../../services/ri-api.service';
import type { ResearchAdminStatus, ResearchToolCatalogEntry } from '../../types/ri.types';

type Scope = 'tenant' | 'global';
type Pending =
  | { kind: 'pause'; pause: boolean; scope: Scope }
  | { kind: 'tool'; tool: ResearchToolCatalogEntry; enabled: boolean; scope: Scope };

/**
 * Research Intelligence admin (`intel.admin`; plan §8 Admin, NFR-13, runbook "pause/resume, disable a tool"): the
 * organisation's kill switch (and the platform-wide one, from House only — the engine refuses it elsewhere), per-tool
 * enable/disable (organisation or platform-wide), the import re-scan, and the runtime status. Every switch takes effect
 * within one agent step (≤ 30 s). Pausing is a consequential action: reason + the typed word PAUSE; the engine's refusal
 * is shown in place.
 */
@Component({
  selector: 'app-ri-admin',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiTypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Admin — kill switches and tools</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="muted small">
      Runbook: <code>docs/runbooks/research-intelligence-operations.md</code> (engine repository). A
      switch takes effect within one agent step (≤ 30 s). The exposure ledger keeps recording while
      research is paused.
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-admin-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    <app-rs-panel-state
      [state]="state()"
      emptyText="The engine returned no status."
      (retry)="load()"
    />

    @if (status(); as s) {
      <section class="panel" aria-labelledby="ri-admin-state" data-testid="ri-admin-state">
        <h3 id="ri-admin-state">Status</h3>
        <dl class="kv">
          <dt>Platform agents</dt>
          <dd [class.bad]="!s.platformAgentsEnabled" data-testid="ri-admin-platform">
            {{ s.platformAgentsEnabled ? 'Enabled' : 'Switched off platform-wide' }} · ceiling
            {{ levelLabel(s.platformMaxLevel) }}
          </dd>
          <dt>Platform kill switch</dt>
          <dd [class.bad]="s.globalPaused" data-testid="ri-admin-global">
            {{ s.globalPaused ? 'PAUSED' : 'Running' }}
            @if (s.globalReason) {
              — “{{ s.globalReason }}”
            }
            <span class="muted small">(version {{ s.globalVersion }})</span>
          </dd>
          <dt>This organisation</dt>
          <dd [class.bad]="s.tenantPaused || !s.tenantEnabled" data-testid="ri-admin-tenant">
            {{ !s.tenantEnabled ? 'Off (standing policy)' : s.tenantPaused ? 'PAUSED' : 'Running' }}
            @if (s.tenantPausedReason) {
              — “{{ s.tenantPausedReason }}”
            }
          </dd>
          <dt>Research Studio</dt>
          <dd>
            admissions {{ s.studioAdmissionsPaused ? 'paused' : 'open' }}, batch
            {{ s.studioBatchPaused ? 'paused' : 'running' }}
            @if (s.studioDisabledCapabilities.length) {
              — disabled: {{ s.studioDisabledCapabilities.join(', ') }}
            }
          </dd>
          <dt>Active</dt>
          <dd data-testid="ri-admin-active">
            {{ s.activeRuns }} run(s), {{ s.activeMandates }} mandate(s)
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-admin-kill">
        <h3 id="ri-admin-kill">Kill switch</h3>
        <p class="muted small">
          Pausing stops every agent step at its next check; runs resume from their recorded state
          after Resume.
        </p>
        <div class="row">
          <button
            type="button"
            class="btn btn-lg"
            [class.btn-danger]="!s.tenantPaused"
            data-testid="ri-admin-tenant-toggle"
            (click)="ask({ kind: 'pause', pause: !s.tenantPaused, scope: 'tenant' })"
          >
            {{
              s.tenantPaused
                ? 'Resume research for this organisation…'
                : 'Pause research for this organisation…'
            }}
          </button>
          @if (house()) {
            <button
              type="button"
              class="btn btn-lg"
              [class.btn-danger]="!s.globalPaused"
              data-testid="ri-admin-global-toggle"
              (click)="ask({ kind: 'pause', pause: !s.globalPaused, scope: 'global' })"
            >
              {{
                s.globalPaused ? 'Resume research platform-wide…' : 'Pause research platform-wide…'
              }}
            </button>
          }
        </div>
        @if (!house()) {
          <p class="muted small">
            The platform-wide switch is operated from the House organisation.
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-admin-tools">
        <h3 id="ri-admin-tools">Agent tools</h3>
        <p class="muted small">
          The tool gateway is the only path from an agent to the platform. A disabled tool is
          refused at the next call (the refusal is an audit row the agent sees).
        </p>
        <div class="filters">
          <label>
            Filter
            <input
              class="input"
              [ngModel]="toolFilter()"
              (ngModelChange)="toolFilter.set($event)"
              data-testid="ri-admin-tool-filter"
            />
          </label>
        </div>
        @if (!tools().length) {
          <p class="muted" role="status">No tools match.</p>
        } @else {
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Agent tools and their switches
              </caption>
              <thead>
                <tr>
                  <th scope="col">Tool</th>
                  <th scope="col">Class</th>
                  <th scope="col">Needs</th>
                  <th scope="col">Organisation</th>
                  <th scope="col">Platform</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (t of tools(); track t.name) {
                  <tr [attr.data-testid]="'ri-admin-tool-' + t.name">
                    <th scope="row">
                      <code>{{ t.name }}</code> <span class="muted small">v{{ t.version }}</span>
                      @if (t.irreversibility) {
                        <div class="small tone-bad">
                          Irreversible for agents: {{ t.irreversibility }}
                        </div>
                      }
                    </th>
                    <td>{{ t.riskClass }}</td>
                    <td class="small">
                      <code>{{ t.requiredPermission }}</code> · {{ t.minLevel }}+
                    </td>
                    <td [class]="t.enabledOrganisation ? 'tone-ok' : 'tone-bad'">
                      {{ t.enabledOrganisation ? 'Enabled' : 'Disabled' }}
                    </td>
                    <td [class]="t.enabledPlatform ? 'tone-ok' : 'tone-bad'">
                      {{ t.enabledPlatform ? 'Enabled' : 'Disabled' }}
                      @if (t.disabledReason) {
                        <div class="small muted">{{ t.disabledReason }}</div>
                      }
                    </td>
                    <td>
                      <div class="row">
                        <button
                          type="button"
                          class="btn btn-sm"
                          [class.btn-danger]="t.enabledOrganisation"
                          [attr.aria-label]="
                            (t.enabledOrganisation ? 'Disable…' : 'Enable…') +
                            ' ' +
                            t.name +
                            ' for this organisation'
                          "
                          [attr.data-testid]="'ri-admin-tool-toggle-' + t.name"
                          (click)="
                            ask({
                              kind: 'tool',
                              tool: t,
                              enabled: !t.enabledOrganisation,
                              scope: 'tenant',
                            })
                          "
                        >
                          {{ t.enabledOrganisation ? 'Disable…' : 'Enable…' }}
                        </button>
                        @if (house()) {
                          <button
                            type="button"
                            class="btn btn-sm"
                            [class.btn-danger]="t.enabledPlatform"
                            [attr.aria-label]="
                              (t.enabledPlatform
                                ? 'Disable platform-wide…'
                                : 'Enable platform-wide…') +
                              ' ' +
                              t.name
                            "
                            (click)="
                              ask({
                                kind: 'tool',
                                tool: t,
                                enabled: !t.enabledPlatform,
                                scope: 'global',
                              })
                            "
                          >
                            {{
                              t.enabledPlatform ? 'Disable platform-wide…' : 'Enable platform-wide…'
                            }}
                          </button>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-admin-import">
        <h3 id="ri-admin-import">Import scan</h3>
        <p class="muted small">
          Re-reads the repository research ledgers (TRIALS.md, CHARTER programmes, findings files)
          and proposes structured records; they are accepted automatically when two independent
          extractions and the verifier agree.
        </p>
        <button type="button" class="btn" data-testid="ri-admin-scan" (click)="scanOpen.set(true)">
          Scan the ledgers…
        </button>
      </section>
    }

    <app-confirm-dialog
      [open]="scanOpen()"
      title="Scan the research ledgers"
      message="Proposes structured records from the repository ledgers. Records two independent extractions agree on are accepted automatically; ambiguous ones stay out of evidence."
      confirmLabel="Scan"
      [loading]="busy()"
      (confirm)="scan()"
      (cancelled)="scanOpen.set(false)"
    />

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="dialogTone()"
      [max]="1000"
      [problems]="dialogProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (needsTyped()) {
        <app-ri-typed-confirm [word]="typedWord" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiAdminPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly memory = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly levelLabel = levelLabel;
  readonly typedWord = 'PAUSE';

  readonly state = signal<PanelState<ResearchAdminStatus>>(IDLE);
  readonly status = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly toolFilter = signal('');
  readonly tools = computed(() => {
    const f = this.toolFilter().trim().toLowerCase();
    const all = this.status()?.tools ?? [];
    return f
      ? all.filter(
          (t) => t.name.toLowerCase().includes(f) || String(t.riskClass).toLowerCase().includes(f),
        )
      : all;
  });
  /** House (or a legacy session, which acts in House): the platform-wide switches are offered. */
  readonly house = computed(
    () => (this.auth.activeTenant()?.id ?? HOUSE_TENANT_ID) === HOUSE_TENANT_ID,
  );

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  /** Pausing (or disabling platform-wide) needs the typed word; resuming and enabling do not. */
  readonly needsTyped = computed(() => {
    const p = this.pending();
    return (
      !!p &&
      ((p.kind === 'pause' && p.pause) || (p.kind === 'tool' && !p.enabled && p.scope === 'global'))
    );
  });
  readonly dialogProblems = computed(() =>
    this.needsTyped() && !typedMatches(this.typed(), this.typedWord)
      ? [`Type ${this.typedWord} to confirm.`]
      : [],
  );
  readonly dialogTone = computed<'primary' | 'danger'>(() => {
    const p = this.pending();
    return p && ((p.kind === 'pause' && p.pause) || (p.kind === 'tool' && !p.enabled))
      ? 'danger'
      : 'primary';
  });
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    const where = p.scope === 'global' ? 'platform-wide' : 'for this organisation';
    if (p.kind === 'pause') return `${p.pause ? 'Pause' : 'Resume'} research ${where}`;
    return `${p.enabled ? 'Enable' : 'Disable'} ${p.tool.name} ${where}`;
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    if (p.kind === 'pause')
      return p.pause
        ? `Every agent step ${p.scope === 'global' ? 'of every organisation ' : ''}stops at its next check (≤ 30 s). Mandates, budgets and findings are kept.`
        : 'Agents resume from their recorded state at the next scheduler cycle.';
    return p.enabled
      ? `Agents may call ${p.tool.name} again (subject to permission, mandate and budget).`
      : `Every call to ${p.tool.name} is refused from the next step${p.scope === 'global' ? ' in every organisation' : ''}.`;
  });
  readonly dialogConfirm = computed(() => {
    const p = this.pending();
    if (!p) return 'Apply';
    if (p.kind === 'pause') return p.pause ? 'Pause' : 'Resume';
    return p.enabled ? 'Enable' : 'Disable';
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('admin').subscribe(() => {
        if (!this.pending() && !this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.status())
      this.state.set(this.status() ? { ...this.state(), status: 'ready' } : LOADING);
    this.api.adminStatus().subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The status could not be read.');
        if (quiet && s.status !== 'ready' && this.status()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.status()) return;
        this.state.set(failureState<ResearchAdminStatus>(e, 'The status could not be read.'));
      },
    });
  }

  ask(p: Pending): void {
    this.dialogError.set(null);
    this.typed.set('');
    this.pending.set(p);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.pending();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    let call: Observable<ResponseData<unknown>>;
    if (p.kind === 'pause') call = this.api.setPause(p.pause, { scope: p.scope, reason });
    else call = this.api.setTool(p.tool.name, { enabled: p.enabled, scope: p.scope, reason });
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
      if (isVersionConflict(r.responseCode, msg)) {
        this.pending.set(null);
        this.notice.set({
          tone: 'warn',
          text: `The switches changed since this page loaded (${msg}). Reloaded — check and try again.`,
        });
        this.load();
        return;
      }
      this.dialogError.set(msg);
      return;
    }
    this.pending.set(null);
    if (r.data)
      this.state.set({ status: 'ready', data: r.data as ResearchAdminStatus, message: null });
    this.notice.set({ tone: 'ok', text: r.message ?? 'Applied.' });
    this.load(true);
  }

  readonly scanOpen = signal(false);

  scan(): void {
    this.busy.set(true);
    this.memory.scanImports().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.scanOpen.set(false);
        this.notice.set(
          r.status
            ? { tone: 'ok', text: r.message ?? 'Scan started; proposals appear under Imports.' }
            : { tone: 'bad', text: r.message ?? 'The scan was refused.' },
        );
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.scanOpen.set(false);
        this.notice.set({ tone: 'bad', text: writeFailure(e, 'The scan was refused.').message });
      },
    });
  }
}
