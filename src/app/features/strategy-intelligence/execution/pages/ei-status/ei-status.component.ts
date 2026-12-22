import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { ANALYSE_CONFIRM_WORD, barSourceText, barsOf, pctText } from '../../model/execution-logic';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { ExecutionPassResult, ExecutionStatus } from '../../types/execution.types';

/**
 * Status (`GET status`, smx.read): the platform / worker / organisation switches, the observe-only capture and its
 * breaker, the backlog and record counts, the data limitations. `smx.admin` may run the organisation's pass now
 * (`POST admin/analyse`): confirmed with the typed word; refused `-11` while the module is off (shown in the engine's words).
 */
@Component({
  selector: 'app-ei-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Status</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state [state]="state()" (retry)="load()" />
    @if (state().data; as s) {
      <section class="panel" aria-labelledby="ei-st-sw-h" data-testid="ei-st-switches">
        <h3 id="ei-st-sw-h">Switches</h3>
        <dl class="kv">
          <dt>Organisation</dt>
          <dd data-testid="ei-st-enabled">
            <span class="pill" [class.tone-ok]="s.enabled" [class.tone-muted]="!s.enabled">{{
              s.enabled ? 'on' : 'off'
            }}</span>
            ({{ s.source }})
          </dd>
          <dt>Platform</dt>
          <dd>{{ s.platformEnabled ? 'on' : 'off' }}</dd>
          <dt>Worker</dt>
          <dd>{{ s.workerEnabled ? 'on' : 'off' }}</dd>
          <dt>Capture (observe-only)</dt>
          <dd data-testid="ei-st-capture">
            {{ s.captureEnabled ? 'on' : 'off' }}
            @if (s.captureBreakerOpen) {
              <span class="pill tone-bad">breaker open — capture paused</span>
            }
          </dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="ei-st-c-h" data-testid="ei-st-counts">
        <h3 id="ei-st-c-h">Records</h3>
        <dl class="kv">
          <dt>Execution chains (orders)</dt>
          <dd>
            <a routerLink="chains">{{ s.chains }}</a>
          </dd>
          <dt>Divergence analyses</dt>
          <dd>
            <a routerLink="divergences">{{ s.divergences }}</a>
          </dd>
          <dt>Open routes to research</dt>
          <dd>
            <a routerLink="routes">{{ s.openRoutes }}</a>
          </dd>
          <dt>Captures</dt>
          <dd>{{ s.captures }}</dd>
          <dt>Capture backlog</dt>
          <dd data-testid="ei-st-backlog">
            {{ s.outboxPending }} pending
            @if (s.outboxParked) {
              · <span class="bad">{{ s.outboxParked }} parked (gave up after the retry limit)</span>
            }
          </dd>
          <dt>Newest chain known</dt>
          <dd>{{ s.latestChainKnownAtUtc ? utc(s.latestChainKnownAtUtc) : 'none yet' }}</dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="ei-st-b-h" data-testid="ei-st-thresholds">
        <h3 id="ei-st-b-h">Materiality bars in effect</h3>
        @if (bars(); as b) {
          <dl class="kv">
            <dt>Excess over the assumption</dt>
            <dd data-testid="ei-st-bar-excess">
              &gt; {{ pct(b.excess.value) }} · {{ source(b.excess.source) }}
              <code class="small">{{ b.excess.key }}</code>
            </dd>
            <dt>Comparable fills</dt>
            <dd data-testid="ei-st-bar-fills">
              ≥ {{ b.fills.value }} · {{ source(b.fills.source) }}
              <code class="small">{{ b.fills.key }}</code>
            </dd>
            <dt>Distinct sessions</dt>
            <dd data-testid="ei-st-bar-sessions">
              ≥ {{ b.sessions.value }} · {{ source(b.sessions.source) }}
              <code class="small">{{ b.sessions.key }}</code>
            </dd>
          </dl>
          <p class="small muted">
            An organisation can never go below 30 fills or 5 sessions. Each divergence keeps the
            bars it was judged against.
          </p>
        } @else {
          <p class="small">This engine did not report the bars.</p>
        }
      </section>
      @if (s.dataLimitations.length) {
        <section class="panel" aria-labelledby="ei-st-l-h" data-testid="ei-st-limitations">
          <h3 id="ei-st-l-h">What the data cannot say</h3>
          <ul class="plain">
            @for (l of s.dataLimitations; track $index) {
              <li class="small">{{ l }}</li>
            }
          </ul>
        </section>
      }
    }

    @if (canAdmin) {
      <section class="panel" aria-labelledby="ei-st-a-h" data-testid="ei-st-analyse">
        <h3 id="ei-st-a-h">Run the pass now</h3>
        <p class="small muted">
          Optional: the worker runs on its own. Records captures, rebuilds chains, analyses
          divergences and routes them to research — it never places, changes or sizes an order.
        </p>
        <button
          type="button"
          class="btn btn-sm"
          (click)="review()"
          [disabled]="!!offReason()"
          [attr.aria-describedby]="offReason() ? 'ei-st-analyse-off' : null"
          data-testid="ei-st-analyse-start"
        >
          Run the pass now…
        </button>
        @if (offReason(); as why) {
          <p class="small muted" id="ei-st-analyse-off" data-testid="ei-st-analyse-off">
            {{ why }}
          </p>
        }
        @if (notice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ei-st-notice"
          >
            <span>{{ n.text }}</span>
          </p>
        }
        @if (result(); as r) {
          <dl class="kv" data-testid="ei-st-result">
            <dt>Captures recorded</dt>
            <dd>{{ r.capturesRecorded }}</dd>
            <dt>Chains</dt>
            <dd>
              {{ r.chains.written }} written of {{ r.chains.examined }} examined ({{
                r.chains.unchanged
              }}
              unchanged)
            </dd>
            <dt>Divergences</dt>
            <dd>
              @if (r.divergences; as d) {
                {{ d.written }} written of {{ d.analysed }} analysed · {{ d.routed }} routed ·
                {{ d.stopped }} stopped · {{ d.reopened }} reopened
              } @else {
                not analysed in this pass
              }
            </dd>
          </dl>
        }
      </section>
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Run the execution-intelligence pass now?"
      message="The organisation's pass runs immediately (the same pass the worker runs). It writes chains, divergences and routes; it never touches an order or a strategy."
      confirmLabel="Run the pass"
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== confirmWord"
      (confirm)="analyse()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class EiStatusPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly confirmWord = ANALYSE_CONFIRM_WORD;
  readonly utc = utc;
  readonly state = signal<PanelState<ExecutionStatus>>(LOADING);
  readonly bars = computed(() => barsOf(this.state().data?.thresholds));
  readonly pct = (v: number) => pctText(v, 0);
  readonly source = barSourceText;
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly result = signal<ExecutionPassResult | null>(null);
  /**
   * Why "Run the pass" cannot run, from the status this page already read: the engine refuses it (`-11`) while the
   * organisation's effective switch (`enabled`) is off. Null = it can be offered (or the status is not known yet — the
   * engine still decides).
   */
  readonly offReason = computed(() => {
    const s = this.state().data;
    if (!s || s.enabled) return null;
    const parts = [!s.platformEnabled && 'platform off', !s.workerEnabled && 'worker off'].filter(
      Boolean,
    );
    return `Not available: execution intelligence is off for the organisation (${s.source}${parts.length ? '; ' + parts.join(', ') : ''}) — the engine refuses the pass while it is off.`;
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('status')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the status.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the status.'));
      },
    });
  }

  review(): void {
    if (this.offReason()) return;
    this.typed.set('');
    this.notice.set(null);
    this.confirming.set(true);
  }

  analyse(): void {
    if (this.typed().trim() !== this.confirmWord) return;
    this.busy.set(true);
    this.api.analyse().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status && r.data) {
          this.result.set(r.data);
          this.notice.set({ tone: 'ok', text: r.message || 'The pass ran.' });
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.notice.set({
            tone: 'bad',
            text: r?.message || 'The engine refused to run the pass.',
          });
          // `-11`: switched off since the status was read — re-read it so the action shows why it is unavailable
          if (r?.responseCode === '-11') this.load(true);
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused to run the pass.').message,
        });
      },
    });
  }
}
