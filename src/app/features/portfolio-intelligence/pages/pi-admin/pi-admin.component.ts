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

import { AuthService } from '@core/auth/auth.service';
import { HOUSE_TENANT_ID } from '@core/storage/app-storage';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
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
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    @if (notice(); as n) {
      <p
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

    <section class="panel" aria-labelledby="pi-admin-title">
      <div class="panel__head">
        <h2 id="pi-admin-title">Admin — kill switch, capture, stream and timelines</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <p class="muted small">
        Runbook: <code>docs/runbooks/portfolio-intelligence-operations.md</code> (engine
        repository). The organisation switch is the layered setting
        <code>PortfolioIntelligence:Enabled</code> (Organisation → Settings); the level ceilings
        come in later phases.
      </p>
      <app-rs-panel-state
        [state]="state()"
        emptyText="The engine returned no status."
        (retry)="load()"
      />
      @if (state().data; as s) {
        <section class="panel" aria-labelledby="pi-admin-kill" data-testid="pi-admin-kill">
          <h3 id="pi-admin-kill">Kill switch</h3>
          @if (!switchState().available) {
            <p class="unavailable" role="status" data-testid="pi-admin-pause-unavailable">
              <strong>Not available yet.</strong> This engine does not expose pause / resume for
              Portfolio Intelligence yet. The switch appears here on its own as soon as it does —
              nothing to do.
            </p>
          } @else {
            <p class="muted small">
              Pausing stops Portfolio Intelligence work (timelines, reconciliations, comparisons) at
              its next step. Opportunity capture, orders, allocations and bindings are never
              touched. Resume continues from the recorded state.
            </p>
            <p
              class="effective"
              [class.bad]="switchState().paused"
              role="status"
              data-testid="pi-admin-effective"
            >
              <strong>{{ headline() }}</strong>
              @if (switchState().scope === 'global' && globalReason()) {
                — “{{ globalReason() }}”
              }
            </p>
            <dl class="kv">
              <dt>This organisation’s switch</dt>
              <dd [class.bad]="switchState().tenantPaused" data-testid="pi-admin-tenant-paused">
                {{ switchState().tenantPaused ? 'PAUSED' : 'Running' }}
                @if (switchState().tenantPaused && s.pausedReason) {
                  — “{{ s.pausedReason }}”
                }
                @if (switchState().tenantPaused && (s.pausedAtUtc || s.pausedBy)) {
                  <span class="muted small">
                    ({{ s.pausedAtUtc ? utc(s.pausedAtUtc) : ''
                    }}{{ s.pausedBy ? ' by ' + s.pausedBy : '' }})
                  </span>
                }
              </dd>
              <dt>Platform-wide</dt>
              <dd [class.bad]="switchState().globalPaused" data-testid="pi-admin-global-paused">
                {{ switchState().globalPaused ? 'PAUSED for every organisation' : 'Running' }}
                @if (switchState().globalPaused && globalReason()) {
                  — “{{ globalReason() }}”
                }
                @if (!isHouse()) {
                  <span class="muted small">(operated from House)</span>
                }
              </dd>
            </dl>
            @if (switchState().globalPaused && !switchState().tenantPaused) {
              <p class="muted small" data-testid="pi-admin-global-note">
                Work stays stopped while the platform-wide pause is on, whatever this organisation’s
                own switch says.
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
        </section>

        <dl class="kv" data-testid="pi-admin-status">
          <dt>This organisation</dt>
          <dd [class.warn]="!s.enabled" data-testid="pi-admin-enabled">
            {{
              s.enabled
                ? 'Enabled (timelines and reconciliations are built)'
                : 'Off — capture continues; timelines are not built'
            }}
          </dd>
          <dt>Opportunity capture</dt>
          <dd
            [class.bad]="!s.captureEnabled || s.captureBreakerOpen"
            data-testid="pi-admin-capture"
          >
            {{ s.captureEnabled ? 'On' : 'Off' }} · breaker
            {{ s.captureBreakerOpen ? 'OPEN (capture paused, orders unaffected)' : 'closed' }} ·
            budget {{ s.captureBudgetMs }} ms per decision
          </dd>
          <dt>Capture first seen</dt>
          <dd>{{ s.captureFirstSeenUtc ? utc(s.captureFirstSeenUtc) : 'never' }}</dd>
          <dt>Outbox backlog</dt>
          <dd [class.warn]="s.outboxPending > 0" data-testid="pi-admin-backlog">
            {{ s.outboxPending }} pending, {{ s.outboxParked }} parked
            @if (s.oldestPendingStagedUtc) {
              · oldest staged {{ utc(s.oldestPendingStagedUtc) }}
            }
          </dd>
          <dt>Records</dt>
          <dd>{{ s.records }}</dd>
          <dt>Timelines</dt>
          <dd>
            {{ s.accountsWithTimeline }} account(s) · last build
            {{ s.lastTimelineBuildUtc ? utc(s.lastTimelineBuildUtc) : 'never' }}
          </dd>
        </dl>
        <p class="muted small">Process switches are those of the API process that answered.</p>
      }
    </section>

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
