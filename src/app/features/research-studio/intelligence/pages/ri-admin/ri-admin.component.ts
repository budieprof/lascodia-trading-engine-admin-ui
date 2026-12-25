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
import type { ResponseData } from '@core/api/api.types';
import { HOUSE_TENANT_ID } from '@core/storage/app-storage';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  count,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { RiStaleComponent } from '../../components/ri-kit';
import { INTEL } from '../../model/ri-links';
import { isVersionConflict, levelLabel, typedMatches } from '../../model/ri-logic';
import { riLabel, riState } from '../../model/ri-states';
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
 * within one agent step (≤ 30 s). Pausing is a consequential action: reason + the typed word PAUSE; disabling a tool
 * platform-wide takes the typed word DISABLE (never PAUSE — it is not a pause); the engine's refusal is shown in place.
 * Every switch is an optional override — research never waits for it.
 */
@Component({
  selector: 'app-ri-admin',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tb {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        align-items: flex-end;
      }
      .tb label {
        display: grid;
        gap: 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .tb label.chk {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        text-transform: none;
        letter-spacing: 0;
        font-size: 12.5px;
        font-weight: 400;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
      }
      .pad {
        padding: 10px 14px;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading' && !status()) {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="facts" [count]="7" label="Loading the admin status…" />
        <rk-skeleton shape="table" [count]="5" />
      </div>
    } @else if (!status()) {
      <div class="panel__head">
        <h2>Kill switches and tools</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <rk-state [panel]="state()" emptyText="The engine returned no status." (retry)="load()" />
    }

    @if (status(); as s) {
      <rk-page-shell
        eyebrow="Research Intelligence · admin · intel.admin"
        title="Kill switches and tools"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Research at a glance"
        [asOf]="readAt()"
        source="admin/status"
        testId="ri-admin-state"
      >
        <ng-container rkStatus>
          <span data-testid="ri-admin-effective"><rk-chip [state]="effective()" /></span>
          <rk-chip
            [tone]="s.platformAgentsEnabled ? 'ok' : 'bad'"
            [label]="s.platformAgentsEnabled ? 'Platform agents on' : 'Platform agents off'"
          />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <button
            type="button"
            class="btn btn-sm"
            data-testid="ri-admin-tenant-toggle"
            [disabled]="!s.tenantEnabled"
            [attr.aria-describedby]="!s.tenantEnabled ? 'ri-admin-off-why' : null"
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
              class="btn btn-sm"
              data-testid="ri-admin-global-toggle"
              (click)="ask({ kind: 'pause', pause: !s.globalPaused, scope: 'global' })"
            >
              {{
                s.globalPaused ? 'Resume research platform-wide…' : 'Pause research platform-wide…'
              }}
            </button>
          }
        </ng-container>
        <p rkLede class="lede">
          Research runs on its own. These switches are optional; each takes effect within one agent
          step (≤ 30 s), runs resume from their recorded state after Resume, and the exposure ledger
          keeps recording while research is paused. Runbook:
          <code>docs/runbooks/research-intelligence-operations.md</code> (engine repository).
          @if (!s.tenantEnabled) {
            <span id="ri-admin-off-why"
              >This organisation's research is off by standing policy — pausing would change
              nothing.</span
            >
          }
          @if (!house()) {
            The platform-wide switch is operated from the House organisation.
          }
        </p>
        <ng-container rkNotice>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
          @if (notice(); as n) {
            <p
              class="notice"
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="ri-admin-notice"
            >
              <span
                >{{ n.text }}
                @if (n.imports) {
                  <a [routerLink]="[intel, 'imports']">Open the import queue →</a>
                }
              </span>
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
        </ng-container>

        <rk-section
          title="Agent tools"
          [count]="s.tools.length"
          countNoun="tools"
          hint="The tool gateway is the only path from an agent to the platform. A disabled tool is refused at the next call (the refusal is an audit row the agent sees)."
          [flush]="tools().length > 0"
        >
          <div rkToolbar class="tb">
            <label>
              Filter
              <input
                class="input"
                [ngModel]="toolFilter()"
                (ngModelChange)="toolFilter.set($event)"
                placeholder="name, class or role"
                data-testid="ri-admin-tool-filter"
              />
            </label>
            <label class="chk">
              <input
                type="checkbox"
                [ngModel]="disabledOnly()"
                (ngModelChange)="disabledOnly.set($event)"
                data-testid="ri-admin-tool-disabled-only"
              />
              Disabled only
            </label>
          </div>
          @if (!s.tools.length) {
            <rk-state
              status="empty"
              [compact]="true"
              title="No tools in the catalogue"
              message="The engine registers its agent tools at start-up."
            />
          } @else if (!tools().length) {
            <p class="muted pad" role="status">No tools match the filter.</p>
          } @else {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Agent tools table">
              <table class="rk-table">
                <caption class="sr-only"> Agent tools and their switches </caption>
                <thead>
                  <tr>
                    <th scope="col">Tool</th>
                    <th scope="col">Class</th>
                    <th scope="col">Needs</th>
                    <th scope="col">Roles</th>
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
                          <div>
                            <rk-chip
                              tone="bad"
                              label="Irreversible for agents"
                              size="sm"
                              [hint]="t.irreversibility"
                            />
                            <div class="sub">{{ t.irreversibility }}</div>
                          </div>
                        }
                        @if (t.studioCapability) {
                          <div class="sub">
                            Studio capability <code>{{ t.studioCapability }}</code>
                          </div>
                        }
                      </th>
                      <td><rk-chip [state]="riskState(t.riskClass)" size="sm" /></td>
                      <td>
                        <code>{{ t.requiredPermission }}</code>
                        <div class="sub">{{ label('level', t.minLevel) }} or higher</div>
                      </td>
                      <td>
                        <div class="chips">
                          @for (r of t.roles; track r) {
                            <a [routerLink]="[intel, 'agents']" [queryParams]="{ role: r }">{{
                              r
                            }}</a>
                          } @empty {
                            <span class="muted">none</span>
                          }
                        </div>
                      </td>
                      <td>
                        <rk-chip
                          [tone]="t.enabledOrganisation ? 'ok' : 'bad'"
                          [label]="t.enabledOrganisation ? 'Enabled' : 'Disabled'"
                          size="sm"
                        />
                      </td>
                      <td>
                        <rk-chip
                          [tone]="t.enabledPlatform ? 'ok' : 'bad'"
                          [label]="t.enabledPlatform ? 'Enabled' : 'Disabled'"
                          size="sm"
                        />
                        @if (t.disabledReason) {
                          <div class="sub">{{ t.disabledReason }}</div>
                        }
                      </td>
                      <td>
                        <div class="row">
                          <button
                            type="button"
                            class="btn btn-sm"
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
                              [attr.aria-label]="
                                (t.enabledPlatform
                                  ? 'Platform-wide: disable…'
                                  : 'Platform-wide: enable…') +
                                ' ' +
                                t.name
                              "
                              [attr.data-testid]="'ri-admin-tool-global-' + t.name"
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
                                t.enabledPlatform
                                  ? 'Platform-wide: disable…'
                                  : 'Platform-wide: enable…'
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
        </rk-section>

        <rk-section
          title="Import scan"
          hint="Re-reads the repository research ledgers (TRIALS.md, CHARTER programmes, findings files) and proposes structured records; they are accepted on their own when two independent extractions and the verifier agree."
        >
          <div class="row">
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-admin-scan"
              (click)="scanOpen.set(true)"
            >
              Scan the ledgers…
            </button>
            <a [routerLink]="[intel, 'imports']">Import review queue →</a>
          </div>
        </rk-section>
      </rk-page-shell>
    }

    <app-confirm-dialog
      [open]="scanOpen()"
      title="Scan the research ledgers"
      message="Proposes structured records from the repository ledgers. Records two independent extractions agree on are accepted automatically; ambiguous ones stay out of evidence. Nothing already in research memory changes."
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
      [blocked]="typedBlocked()"
      [focusCancel]="dialogTone() === 'danger'"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (typedWord(); as w) {
        <app-typed-confirm [word]="w" [(typed)]="typed" />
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
  readonly riskState = (v: string): RkState => riState('riskClass', v);
  readonly label = riLabel;
  readonly intel = INTEL;

  readonly state = signal<PanelState<ResearchAdminStatus>>(IDLE);
  readonly status = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly toolFilter = signal('');
  readonly disabledOnly = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly tools = computed(() => {
    const f = this.toolFilter().trim().toLowerCase();
    let all = this.status()?.tools ?? [];
    if (this.disabledOnly()) all = all.filter((t) => !t.enabledOrganisation || !t.enabledPlatform);
    return f
      ? all.filter(
          (t) =>
            t.name.toLowerCase().includes(f) ||
            String(t.riskClass).toLowerCase().includes(f) ||
            t.roles.some((r) => r.toLowerCase().includes(f)),
        )
      : all;
  });

  /** What actually holds for this organisation: platform pause beats the organisation's own switch. */
  readonly effective = computed<RkState>(() => {
    const s = this.status();
    if (!s) return { tone: 'neutral', label: 'Unknown' };
    if (!s.platformAgentsEnabled) return { tone: 'bad', label: 'Agents off platform-wide' };
    if (s.globalPaused)
      return { tone: 'bad', label: 'Paused platform-wide', hint: s.globalReason ?? undefined };
    if (!s.tenantEnabled) return { tone: 'neutral', label: 'Off by standing policy' };
    if (s.tenantPaused)
      return {
        tone: 'bad',
        label: 'Paused for this organisation',
        hint: s.tenantPausedReason ?? undefined,
      };
    return { tone: 'ok', label: 'Running' };
  });

  readonly facts = computed<RkFact[]>(() => {
    const s = this.status();
    if (!s) return [];
    return [
      {
        label: 'Platform agents',
        value: s.platformAgentsEnabled ? 'Enabled' : 'Switched off platform-wide',
        state: s.platformAgentsEnabled
          ? { tone: 'ok', label: `Enabled · ceiling ${levelLabel(s.platformMaxLevel)}` }
          : { tone: 'bad', label: 'Switched off platform-wide' },
        testId: 'ri-admin-platform',
      },
      {
        label: 'Platform kill switch',
        value: s.globalPaused ? 'Paused' : 'Running',
        state: s.globalPaused ? { tone: 'bad', label: 'Paused' } : { tone: 'ok', label: 'Running' },
        aside: `${s.globalReason ? `“${s.globalReason}” · ` : ''}version ${s.globalVersion}`,
        testId: 'ri-admin-global',
      },
      {
        label: 'This organisation',
        value: !s.tenantEnabled ? 'Off (standing policy)' : s.tenantPaused ? 'Paused' : 'Running',
        state: !s.tenantEnabled
          ? { tone: 'neutral', label: 'Off (standing policy)' }
          : s.tenantPaused
            ? { tone: 'bad', label: 'Paused' }
            : { tone: 'ok', label: 'Running' },
        aside: s.tenantPausedReason ? `“${s.tenantPausedReason}”` : undefined,
        testId: 'ri-admin-tenant',
      },
      {
        label: 'Studio admissions',
        value: s.studioAdmissionsPaused ? 'Paused' : 'Open',
        aside: 'operated on Studio operations',
        route: '/research-studio/ops',
      },
      {
        label: 'Studio batch',
        value: s.studioBatchPaused ? 'Paused' : 'Running',
        route: '/research-studio/ops',
      },
      {
        label: 'Disabled Studio capabilities',
        value: s.studioDisabledCapabilities.length ? s.studioDisabledCapabilities.join(', ') : null,
        empty: 'none',
        route: s.studioDisabledCapabilities.length ? '/research-studio/ops' : undefined,
        mono: true,
      },
      {
        label: 'Active',
        value: `${count(s.activeRuns, 'active run')} · ${count(s.activeMandates, 'active mandate')}`,
        route: [INTEL, 'agents'],
        testId: 'ri-admin-active',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.status();
    if (!s) return [];
    const n = s.tools.length;
    const here = s.tools.filter((t) => t.enabledOrganisation && t.enabledPlatform).length;
    const offPlatform = s.tools.filter((t) => !t.enabledPlatform).length;
    const irreversible = s.tools.filter((t) => !!t.irreversibility).length;
    return [
      {
        label: 'Active runs',
        value: s.activeRuns,
        caption: 'agent runs in progress',
        tone: s.activeRuns ? 'info' : undefined,
      },
      { label: 'Active mandates', value: s.activeMandates, caption: 'funding research now' },
      {
        label: 'Tools enabled here',
        value: `${here} of ${n}`,
        caption: 'organisation and platform both on',
      },
      {
        label: 'Disabled platform-wide',
        value: offPlatform,
        caption: `of ${n} tools`,
        tone: offPlatform ? 'warn' : undefined,
      },
      {
        label: 'Irreversible tools',
        value: irreversible,
        caption: `of ${n} — agents may not undo them`,
        tone: irreversible ? 'bad' : undefined,
      },
    ];
  });
  /** House (or a legacy session, which acts in House): the platform-wide switches are offered. */
  readonly house = computed(
    () => (this.auth.activeTenant()?.id ?? HOUSE_TENANT_ID) === HOUSE_TENANT_ID,
  );

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; imports?: boolean } | null>(
    null,
  );

  /**
   * Pausing needs PAUSE; disabling a tool platform-wide needs DISABLE (it is not a pause — owner review 2026-12-22).
   * Resuming and enabling need no word; an organisation-level tool switch is reason-only (reversible, this organisation).
   */
  readonly typedWord = computed<string | null>(() => {
    const p = this.pending();
    if (!p) return null;
    if (p.kind === 'pause' && p.pause) return 'PAUSE';
    if (p.kind === 'tool' && !p.enabled && p.scope === 'global') return 'DISABLE';
    return null;
  });
  /** The confirm stays disabled until the word is typed — without an error on opening. */
  readonly typedBlocked = computed(() => {
    const w = this.typedWord();
    return !!w && !typedMatches(this.typed(), w);
  });
  /** A problem only once something WRONG has been typed. */
  readonly dialogProblems = computed(() => {
    const w = this.typedWord();
    return w && this.typed().trim() !== '' && !typedMatches(this.typed(), w)
      ? [`Type ${w} to confirm.`]
      : [];
  });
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

  /** `_quiet` is kept for the callers (push / Refresh): every refresh after the first keeps the data. */
  load(_quiet = false): void {
    this.loading.set(true);
    // A refresh keeps the status on screen (its failure is the "could not refresh" bar).
    const keep = !!this.status();
    if (!keep) this.state.set(LOADING);
    this.api.adminStatus().subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The status could not be read.');
        if (keep && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The status could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
        this.refreshError.set(null);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (keep) {
          this.refreshError.set(failureState(e, 'The status could not be read.').message);
          return;
        }
        this.state.set(failureState<ResearchAdminStatus>(e, 'The status could not be read.'));
      },
    });
  }

  ask(p: Pending): void {
    if (p.kind === 'pause' && p.scope === 'tenant' && !this.status()?.tenantEnabled) return;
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
    if (!p || this.typedBlocked()) return;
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
            ? {
                tone: 'ok',
                text: r.message ?? 'Scan started; proposals appear under Imports.',
                imports: true,
              }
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
