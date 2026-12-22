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
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import {
  asPanel,
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  WITHHELD,
  linkStateOf,
} from '../../model/pi-availability';
import { OUTCOME_LABEL, outcomeOfAction, statusTone } from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { CommissionOutcome, PortfolioObservationDto } from '../../types/pi-investigate.types';

/**
 * PI-4 observations (FR-P17): the weaknesses the engine found in stored diagnoses, groups and capacity — computed, never
 * typed — each with its numbers, evidence volume and references, rivals, first check and FINGERPRINT (the same evidence
 * reached another way is the same observation). ZERO-TOUCH: the commission worker commissions on its own; "Commission
 * now" (`portfolio.manage`, confirmed) is an optional override and the engine decides the outcome (replay, answer from
 * memory, duplicate / loop refused, commissioned, reopened) — shown as the engine words it.
 */
@Component({
  selector: 'app-pi-observations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .obs {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin: 8px 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    <div class="panel__head">
      <h2>Observations</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Weaknesses computed from the stored diagnoses, groups and capacity. The commission worker
      turns them into bounded research on its own; nothing here waits for a person.
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter observations">
      <label>
        Account id
        <input
          class="input"
          name="acct"
          inputmode="numeric"
          [(ngModel)]="accountText"
          data-testid="pi-obs-account"
        />
      </label>
      <label>
        Portfolio backtest id
        <input
          class="input"
          name="bt"
          inputmode="numeric"
          [(ngModel)]="backtestText"
          data-testid="pi-obs-backtest"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-obs-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        investigations (PI-4) yet.
      </p>
    } @else {
      <app-rs-panel-state
        [state]="panel()"
        (retry)="load()"
        emptyText="No weakness found: nothing to investigate."
      />
    }
    @if (notice(); as n) {
      <div
        class="notice"
        [class]="'notice notice--' + n.tone"
        role="status"
        data-testid="pi-obs-notice"
      >
        <span>{{ n.text }}</span>
        @if (n.commissionId) {
          <a
            [routerLink]="['/portfolio-intelligence/commissions', n.commissionId]"
            data-testid="pi-obs-notice-link"
            >Open commission #{{ n.commissionId }}</a
          >
        }
      </div>
    }
    @for (o of rows(); track o.fingerprint) {
      <article
        class="obs"
        [attr.aria-label]="o.summary"
        [attr.data-testid]="'pi-obs-' + o.fingerprint"
      >
        <p>
          <span class="pill">{{ o.kind }}</span> <strong>{{ o.summary }}</strong>
          @if (o.blocksReallocation) {
            <span class="pill tone-bad">blocks reallocation</span>
          }
        </p>
        <p class="small">
          Scope {{ o.scope }}
          @if (o.tradingAccountId) {
            ·
            <a [routerLink]="['/portfolio-intelligence/accounts', o.tradingAccountId, 'timeline']"
              >Account #{{ o.tradingAccountId }}</a
            >
          }
          · subjects
          @for (s of o.subjectStrategyIds; track s) {
            <a [routerLink]="['/strategies', s]">#{{ s }}</a
            >{{ $last ? '' : ', ' }}
          } @empty {
            none
          }
          · evidence volume {{ o.evidenceVolume }}
        </p>
        <dl class="kv small">
          <dt>Numbers</dt>
          <dd>
            @for (n of numbers(o); track n[0]) {
              <code>{{ n[0] }}</code> {{ n[1] }}{{ $last ? '' : ' · ' }}
            } @empty {
              —
            }
          </dd>
          <dt>Evidence</dt>
          <dd>
            @for (r of o.evidenceRefs; track r) {
              <code>{{ r }}</code>{{ $last ? '' : ', ' }}
            }
          </dd>
          <dt>Rival explanations</dt>
          <dd>{{ o.rivals.join('; ') || '—' }}</dd>
          <dt>First check</dt>
          <dd>{{ o.firstCheck }}</dd>
          <dt>Supported by the check</dt>
          <dd>{{ o.supported ?? 'inconclusive — research is needed' }}</dd>
          <dt>Fingerprint</dt>
          <dd>
            <code [attr.data-testid]="'pi-obs-fp-' + o.fingerprint">{{ o.fingerprint }}</code>
            <span class="muted">class {{ o.classKey }}</span>
          </dd>
        </dl>
        <p class="small">
          @switch (link(o.commissionId, o.commissionLink)) {
            @case ('linked') {
              Existing commission
              <a [routerLink]="['/portfolio-intelligence/commissions', o.commissionId]"
                >#{{ o.commissionId }}</a
              >
              <span class="pill" [class]="'pill tone-' + tone(o.commissionStatus ?? '')">{{
                o.commissionStatus
              }}</span>
            }
            @case ('withheld') {
              <span [attr.data-testid]="'pi-obs-withheld-' + o.fingerprint"
                >A commission exists, on research {{ withheld }}.</span
              >
            }
            @case ('none') {
              <span [attr.data-testid]="'pi-obs-no-commission-' + o.fingerprint"
                >Not commissioned.</span
              >
            }
            @default {
              <span [attr.data-testid]="'pi-obs-no-commission-' + o.fingerprint"
                >No commission visible to you (none yet, or one on research {{ hidden }}).</span
              >
            }
          }
          @if (canManage) {
            <button
              type="button"
              class="btn btn-sm"
              (click)="confirmFor.set(o)"
              [attr.data-testid]="'pi-obs-commission-' + o.fingerprint"
            >
              Commission now…
            </button>
          }
        </p>
      </article>
    }

    <app-confirm-dialog
      [open]="confirmFor() !== null"
      title="Commission bounded research on this observation?"
      [message]="confirmText()"
      confirmLabel="Commission"
      [loading]="busy()"
      (confirm)="commission()"
      (cancelled)="confirmFor.set(null)"
    />
  `,
})
export class PiObservationsPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one. */
  readonly hidden = HIDDEN_OR_MISSING;
  readonly withheld = WITHHELD;
  readonly link = linkStateOf;
  private readonly api = inject(PiInvestigateApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly tone = statusTone;
  accountText = '';
  backtestText = '';
  readonly state = signal<PiState<PortfolioObservationDto[]>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data ?? []) : [],
  );
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly confirmFor = signal<PortfolioObservationDto | null>(null);
  readonly notice = signal<{
    tone: 'ok' | 'warn' | 'bad';
    text: string;
    commissionId?: number;
  } | null>(null);
  readonly confirmText = computed(() => {
    const o = this.confirmFor();
    return o
      ? `“${o.summary}” (fingerprint ${o.fingerprint.slice(0, 12)}). The engine decides: it may replay an existing commission, answer from research memory, refuse a duplicate or a loop, or commission an RI question with a queued investigation the Research Director ranks and funds. Nothing changes on the account.`
      : '';
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const a = positiveId(q?.get('accountId'));
    if (a) this.accountText = String(a);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('observations').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  numbers(o: PortfolioObservationDto): [string, number][] {
    return Object.entries(o.numbers ?? {}).sort((a, b) => a[0].localeCompare(b[0]));
  }

  apply(): void {
    this.load();
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .observations({
        tradingAccountId: positiveId(this.accountText.trim()),
        portfolioBacktestRunId: positiveId(this.backtestText.trim()),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(piEnvelope(r, 'The engine refused the observations.'));
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the observations.'));
        },
      });
  }

  commission(): void {
    const o = this.confirmFor();
    if (!o) return;
    this.busy.set(true);
    this.api
      .commission({
        tradingAccountId: o.tradingAccountId,
        portfolioBacktestRunId: o.portfolioBacktestRunId,
        observationFingerprint: o.fingerprint,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirmFor.set(null);
          if (r?.status && r.data) this.notice.set(this.outcomeNotice(r.data));
          else if (r?.responseCode === '-202-approval')
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          else
            this.notice.set({
              tone: 'bad',
              text: r?.message || 'The engine refused the commission.',
            });
          this.load(true);
        },
        error: (e) => {
          this.busy.set(false);
          this.confirmFor.set(null);
          this.notice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the commission.').message,
          });
        },
      });
  }

  private outcomeNotice(o: CommissionOutcome): {
    tone: 'ok' | 'warn';
    text: string;
    commissionId: number;
  } {
    const kind = outcomeOfAction(String(o.action));
    const label = kind ? OUTCOME_LABEL[kind] : String(o.action);
    const refused = kind === 'duplicateRefused' || kind === 'loopRefused';
    return {
      tone: refused ? 'warn' : 'ok',
      text: `${label} — ${o.reason} (status ${o.status}${o.investigationId ? `, investigation #${o.investigationId}` : ''}).`,
      commissionId: o.commissionId,
    };
  }
}
