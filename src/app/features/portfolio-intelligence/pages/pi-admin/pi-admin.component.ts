import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { HOUSE_TENANT_ID } from '@core/storage/app-storage';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  age,
  num,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { routeNotServed } from '../../model/pi-availability';
import {
  PAUSE_CONFIRM_WORD,
  pauseHeadline,
  pauseSwitch,
  RESUME_CONFIRM_WORD,
  typedBlocked,
  typedWordProblems,
  utc,
} from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { PiPauseScope, PortfolioIntelligenceStatusDto } from '../../types/pi.types';

export const PAUSE_NOT_SERVED =
  'This engine does not serve pause / resume for Portfolio Intelligence yet — nothing was changed. The switch appears on its own once it does.';

export const CONCURRENT_CHANGE =
  'The switch changed at the same time — nothing was saved. Its current state is shown; decide again.';
export const GLOBAL_OUTSIDE_HOUSE = 'The platform-wide pause is operated from House.';

interface PendingSwitch {
  pause: boolean;
  scope: PiPauseScope;
}

/**
 * Portfolio Intelligence admin (`portfolio.admin`): the kill switch, the organisation's switch
 * (`PortfolioIntelligence:Enabled`), the opportunity-capture switch and breaker of this API process, the stream backlog
 * and the timelines. The kill switch (`POST admin/pause|resume`) pauses or resumes the organisation's PI work — and,
 * from House only, the platform's. Both are consequential: a reason AND the typed word. Until the engine reports a
 * paused state in `GET admin/status` (or a write answers a plain 404) the switch says "not available yet" and offers no
 * control. Capture never blocks an order — a breaker fails closed to "no capture"; pausing PI never touches an order,
 * allocation or binding either.
 */
@Component({
  selector: 'app-pi-admin',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .effective {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        margin: 0 0 10px;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline);
        border-left: 4px solid var(--rk-tone-ok);
        border-radius: 8px;
        font-size: 13px;
      }
      .effective.bad {
        border-left-color: var(--rk-tone-bad);
        background: color-mix(in srgb, var(--rk-tone-bad) 8%, transparent);
      }
      .effective strong {
        font-size: 14px;
      }
      .switches {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 10px;
        margin: 0;
      }
      .switch {
        margin: 0;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        background: var(--rk-surface-sunken);
        min-width: 0;
      }
      .switch h4 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .switch dl {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: 4px 10px;
        margin: 0;
        font-size: 12.5px;
      }
      .switch dt {
        color: var(--text-secondary);
      }
      .switch dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .state {
        font-weight: 650;
      }
      .state.bad {
        color: var(--rk-tone-bad);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .what {
        margin: 0 0 10px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .links {
        margin: 8px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Admin"
      eyebrow="Portfolio Intelligence · Organisation · Kill switch and process status"
      lede="Whether Portfolio Intelligence is running here, and the switch that stops it. Pausing never touches an order, an allocation or a binding; nothing else on this page changes anything."
      [kpis]="kpis()"
      kpiLabel="Stream and timelines"
      [asOf]="readAt()"
      source="GET admin/status · the API process that answered"
      testId="pi-admin"
    >
      <ng-container rkStatus>
        @if (state().data) {
          <rk-chip [state]="statusChip()" />
        }
      </ng-container>
      <app-refresh-button rkActions [refreshing]="loading()" (refresh)="load()" />

      @if (notice(); as n) {
        <p
          rkNotice
          class="notice"
          [class]="'notice notice--' + n.tone"
          [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
          data-testid="pi-admin-notice"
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

      <div class="pi-stack">
        <app-pi-state
          [state]="state()"
          shape="facts"
          loadingLabel="Loading the status…"
          emptyText="The engine returned no status."
          (retry)="load()"
        />
        @if (state().data; as s) {
          <rk-section
            title="Kill switch"
            [level]="3"
            [tone]="switchState().paused ? 'bad' : null"
            hint="Pausing stops Portfolio Intelligence work (timelines, reconciliations, comparisons) at its next step. Opportunity capture, orders, allocations and bindings are never touched. Resume continues from the recorded state."
            testId="pi-admin-kill"
          >
            @if (!switchState().available) {
              <p class="unavailable" role="status" data-testid="pi-admin-pause-unavailable">
                <strong>Not available yet.</strong> This engine does not expose pause / resume for
                Portfolio Intelligence yet. The switch appears here on its own as soon as it does —
                nothing to do.
              </p>
            } @else {
              <p
                class="effective"
                [class.bad]="switchState().paused"
                role="status"
                data-testid="pi-admin-effective"
              >
                <strong>{{ headline() }}</strong>
                @if (switchState().scope === 'global' && globalReason()) {
                  <span>— “{{ globalReason() }}”</span>
                }
              </p>
              <div class="switches">
                <section class="switch" aria-labelledby="pi-admin-sw-tenant">
                  <h4 id="pi-admin-sw-tenant">This organisation’s switch</h4>
                  <dl>
                    <dt>State</dt>
                    <dd
                      class="state"
                      [class.bad]="switchState().tenantPaused"
                      data-testid="pi-admin-tenant-paused"
                    >
                      {{ switchState().tenantPaused ? 'PAUSED' : 'Running' }}
                    </dd>
                    <dt>Reason</dt>
                    <dd>{{ tenantReason() ? '“' + tenantReason() + '”' : '—' }}</dd>
                    <dt>By</dt>
                    <dd>{{ tenantBy() ?? '—' }}</dd>
                    <dt>At</dt>
                    <dd>{{ tenantAt() ? utc(tenantAt()) : '—' }}</dd>
                  </dl>
                </section>
                <section class="switch" aria-labelledby="pi-admin-sw-global">
                  <h4 id="pi-admin-sw-global">Platform-wide</h4>
                  <dl>
                    <dt>State</dt>
                    <dd
                      class="state"
                      [class.bad]="switchState().globalPaused"
                      data-testid="pi-admin-global-paused"
                    >
                      {{ switchState().globalPaused ? 'PAUSED for every organisation' : 'Running' }}
                      @if (!isHouse()) {
                        <span class="muted small">(operated from House)</span>
                      }
                    </dd>
                    <dt>Reason</dt>
                    <dd>{{ globalReason() ? '“' + globalReason() + '”' : '—' }}</dd>
                    <dt>By</dt>
                    <dd>{{ s.pause?.globalChangedBy ?? '—' }}</dd>
                    <dt>At</dt>
                    <dd>{{
                      s.pause?.globalChangedAtUtc ? utc(s.pause?.globalChangedAtUtc) : '—'
                    }}</dd>
                  </dl>
                </section>
              </div>
              @if (switchState().globalPaused && !switchState().tenantPaused) {
                <p class="muted small" data-testid="pi-admin-global-note">
                  Work stays stopped while the platform-wide pause is on, whatever this
                  organisation’s own switch says.
                </p>
              }
              <div class="row">
                <button
                  type="button"
                  class="btn btn-sm"
                  [class.btn-danger]="!switchState().tenantPaused"
                  (click)="ask({ pause: !switchState().tenantPaused, scope: 'tenant' })"
                  data-testid="pi-admin-tenant-toggle"
                >
                  {{
                    switchState().tenantPaused
                      ? 'Resume this organisation…'
                      : 'Pause this organisation…'
                  }}
                </button>
                @if (isHouse()) {
                  <button
                    type="button"
                    class="btn btn-sm"
                    [class.btn-danger]="!switchState().globalPaused"
                    (click)="ask({ pause: !switchState().globalPaused, scope: 'global' })"
                    data-testid="pi-admin-global-toggle"
                  >
                    {{
                      switchState().globalPaused ? 'Resume platform-wide…' : 'Pause platform-wide…'
                    }}
                  </button>
                }
              </div>
            }
          </rk-section>

          <rk-section
            title="Process switches"
            [level]="3"
            hint="The switches of the API process that answered this read (another process may differ until it restarts)."
            testId="pi-admin-status"
          >
            <rk-fact-grid [facts]="processFacts()" [columns]="3" />
            <p class="links">
              The organisation switch is the layered setting
              <code>PortfolioIntelligence:Enabled</code> —
              <a routerLink="/organisation/settings">Organisation → Settings</a>. Runbook:
              <code>docs/runbooks/portfolio-intelligence-operations.md</code> (engine repository).
            </p>
          </rk-section>
        }
      </div>
    </rk-page-shell>

    <app-rs-reason-dialog
      [open]="pending() !== null"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="pending()?.pause ? 'Pause' : 'Resume'"
      [tone]="pending()?.pause ? 'danger' : 'primary'"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="send($event)"
      (cancelled)="close()"
    >
      <app-typed-confirm [word]="confirmWord()" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiAdminPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly state = signal<PanelState<PortfolioIntelligenceStatusDto>>(LOADING);
  readonly loading = signal(false);
  /** When this page last read the status (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  /** A write answered a plain 404: the engine does not serve the switch, whatever the status says. */
  private readonly notServed = signal(false);

  readonly switchState = computed(() => {
    const s = pauseSwitch(this.state().data);
    return this.notServed() ? { ...s, available: false } : s;
  });
  /** The EFFECTIVE state (this organisation's switch OR the platform-wide one), shown to every organisation. */
  readonly headline = computed(() => pauseHeadline(this.switchState()));
  readonly globalReason = computed(() => {
    const s = this.state().data;
    return s?.pause?.globalReason ?? s?.globalPausedReason ?? null;
  });
  /** Platform-wide is a House switch: shown only while acting in House (the engine refuses it elsewhere). */
  readonly isHouse = computed(
    () => (this.auth.activeTenant()?.id ?? HOUSE_TENANT_ID) === HOUSE_TENANT_ID,
  );

  readonly pending = signal<PendingSwitch | null>(null);
  readonly typed = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmWord = computed(() =>
    this.pending()?.pause ? PAUSE_CONFIRM_WORD : RESUME_CONFIRM_WORD,
  );
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), this.confirmWord()));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), this.confirmWord()));
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    const where = p.scope === 'global' ? 'platform-wide' : 'for this organisation';
    return `${p.pause ? 'Pause' : 'Resume'} Portfolio Intelligence ${where}?`;
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    const who = p.scope === 'global' ? 'every organisation' : 'this organisation';
    return p.pause
      ? `Timelines, reconciliations and comparisons of ${who} stop at their next step. Opportunity capture, orders, allocations and bindings are not touched.`
      : `Portfolio Intelligence work of ${who} continues from its recorded state.`;
  });

  /** The organisation's own switch: the effective record's copy when sent, else the top-level fields. */
  readonly tenantReason = computed(() => {
    const s = this.state().data;
    return s?.pause?.tenantReason ?? s?.pausedReason ?? null;
  });
  readonly tenantBy = computed(() => {
    const s = this.state().data;
    return s?.pause?.tenantPausedBy ?? s?.pausedBy ?? null;
  });
  readonly tenantAt = computed(() => {
    const s = this.state().data;
    return s?.pause?.tenantPausedAtUtc ?? s?.pausedAtUtc ?? null;
  });

  /** The title chip: the EFFECTIVE state (a platform-wide pause shows here for every organisation). */
  readonly statusChip = computed<RkState>(() => {
    const sw = this.switchState();
    if (!sw.available)
      return this.state().data?.enabled === false
        ? { tone: 'warn', label: 'Off for this organisation' }
        : { tone: 'neutral', label: 'Kill switch not available yet' };
    if (sw.scope === 'global') return { tone: 'bad', label: 'Paused platform-wide' };
    if (sw.paused) return { tone: 'bad', label: 'Paused here' };
    return this.state().data?.enabled === false
      ? { tone: 'warn', label: 'Off for this organisation' }
      : { tone: 'ok', label: 'Running' };
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      {
        label: 'Outbox backlog',
        value: `${s.outboxPending} pending, ${s.outboxParked} parked`,
        caption: 'staged rows of the opportunity stream',
        tone: s.outboxParked > 0 ? 'bad' : s.outboxPending > 0 ? 'warn' : undefined,
        testId: 'pi-admin-backlog',
      },
      {
        label: 'Oldest pending',
        value: s.oldestPendingStagedUtc ? age(s.oldestPendingStagedUtc) : 'none pending',
        caption: s.oldestPendingStagedUtc
          ? `staged ${utc(s.oldestPendingStagedUtc)}`
          : 'the outbox is empty',
      },
      {
        label: 'Records',
        value: num(s.records),
        unit: s.records === 1 ? 'record' : 'records',
        caption: 'the status read’s record count',
      },
      {
        label: 'Accounts with a timeline',
        value: num(s.accountsWithTimeline),
        unit: s.accountsWithTimeline === 1 ? 'account' : 'accounts',
        caption: s.lastTimelineBuildUtc
          ? `last build ${age(s.lastTimelineBuildUtc)} (${utc(s.lastTimelineBuildUtc)})`
          : 'no timeline built yet',
      },
    ];
  });

  readonly processFacts = computed<RkFact[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      {
        label: 'This organisation',
        value: s.enabled
          ? 'Enabled (timelines and reconciliations are built)'
          : 'Off — capture continues; timelines are not built',
        testId: 'pi-admin-enabled',
        wide: false,
      },
      {
        label: 'Opportunity capture',
        value: s.captureEnabled ? 'On' : 'Off',
        aside: `breaker ${s.captureBreakerOpen ? 'OPEN (capture paused, orders unaffected)' : 'closed'}`,
        testId: 'pi-admin-capture',
      },
      {
        label: 'Capture budget',
        value: num(s.captureBudgetMs),
        unit: 'ms per decision',
        hint: 'A capture that would take longer is skipped — it never delays an order.',
      },
      {
        label: 'Capture first seen',
        value: s.captureFirstSeenUtc ? utc(s.captureFirstSeenUtc) : null,
        empty: 'never',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('admin').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(envelopeState(r, 'The engine refused the status.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the status.'));
      },
    });
  }

  ask(p: PendingSwitch): void {
    this.notice.set(null);
    this.typed.set('');
    this.error.set(null);
    this.pending.set(p);
  }

  close(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  /** `-409`: the switch changed at the same time — close, say so, re-read the status (the person decides again). */
  private concurrentChange(message: string | null | undefined): void {
    this.pending.set(null);
    this.notice.set({ tone: 'warn', text: message || CONCURRENT_CHANGE });
    this.load(true);
  }

  send(reason: string): void {
    const p = this.pending();
    if (!p || this.busy() || this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.setPause(p.pause, { scope: p.scope, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.pending.set(null);
          this.notice.set({
            tone: p.pause ? 'warn' : 'ok',
            text:
              r.message && r.message !== 'Successful'
                ? r.message
                : p.pause
                  ? 'Paused.'
                  : 'Resumed.',
          });
          if (r.data) this.state.set({ status: 'ready', data: r.data, message: null });
          this.load(true);
        } else if (r?.responseCode === '-409') {
          // Someone changed the switch at the same moment: nothing was saved. Show the switch as it is now.
          this.concurrentChange(r.message);
        } else if (r?.responseCode === '-403' && p.scope === 'global') {
          this.error.set(r.message || GLOBAL_OUTSIDE_HOUSE);
        } else if (r?.responseCode === '-202-approval') {
          this.pending.set(null);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused the switch.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        if (e instanceof HttpErrorResponse && e.status === 409) {
          this.concurrentChange((e.error as { message?: string } | null)?.message ?? null);
          return;
        }
        if (routeNotServed(e)) {
          this.pending.set(null);
          this.notServed.set(true);
          this.notice.set({ tone: 'warn', text: PAUSE_NOT_SERVED });
          return;
        }
        this.error.set(writeFailure(e, 'The engine refused the switch.').message);
      },
    });
  }
}
