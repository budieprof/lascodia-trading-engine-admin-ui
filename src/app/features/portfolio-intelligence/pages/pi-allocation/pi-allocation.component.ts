import { PiProposalRefusalsComponent } from '../../components/pi-proposal-refusals/pi-proposal-refusals.component';
import { PiLiveBannerComponent } from '../../components/pi-live-banner/pi-live-banner.component';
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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { REVERT_WORD, claimText, membersOf, multiplierText } from '../../model/pi-govern';
import { isVersionConflict, typedBlocked, typedWordProblems, utc } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type { PortfolioAllocation } from '../../types/pi-govern.types';

/**
 * The account's managed allocation (PI-6, `GET accounts/{id}/allocation`): capacity and claim, every member's lot
 * multiplier in the current overlay (never above 1.0; a 0 is a zero target), a suspended expansion, and the change in effect.
 * `portfolio.admin` may revert the change in effect (typed REVERT) — one step, through the allocation service: it changes the
 * LIVE account's allocation.
 */
@Component({
  selector: 'app-pi-allocation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PiLiveBannerComponent,
    PiProposalRefusalsComponent,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Allocation</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="pi-al-notice"
      >
        <span>{{ n.text }}</span>
      </p>
    }
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-al-unavailable">
        <strong>Not available yet.</strong> This engine does not serve governed application (PI-6)
        yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
    }
    @if (alloc(); as a) {
      @if (a.activeApplicationId) {
        <app-pi-live-banner label="Live account: a change is in effect" data-testid="pi-al-live">
          <a [routerLink]="['/portfolio-intelligence/applications', a.activeApplicationId]"
            >Application #{{ a.activeApplicationId }}</a
          >
          sizes this account's next entries since {{ utc(a.lastChangedAtUtc) }}.
          @if (canAdmin) {
            <button
              liveAction
              type="button"
              class="btn btn-sm btn-destructive"
              (click)="openRevert()"
              data-testid="pi-al-revert"
            >
              Revert the change in effect…
            </button>
          }
        </app-pi-live-banner>
      } @else {
        <p class="small muted" data-testid="pi-al-no-live">
          No change of Portfolio Intelligence is in effect on this account.
        </p>
      }
      <section class="panel" aria-labelledby="pi-al-h" data-testid="pi-al-summary">
        <h3 id="pi-al-h">
          {{
            a.managed
              ? 'Managed by Portfolio Intelligence'
              : 'Not managed (the baseline allocation applies)'
          }}
        </h3>
        @if (a.managed) {
          <p class="notice notice--warn" role="note">
            <span
              ><strong>Live account:</strong> these multipliers size the account's next entries
              under Enforce. They never place or close an order.</span
            >
          </p>
        }
        <dl class="kv">
          <dt>Claim against capacity</dt>
          <dd data-testid="pi-al-claim">{{ claim(a) }}</dd>
          <dt>Allocation version</dt>
          <dd>{{ a.version }} · last changed {{ utc(a.lastChangedAtUtc) }}</dd>
          @if (a.activeApplicationId) {
            <dt>Change in effect</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/applications', a.activeApplicationId]"
                >application #{{ a.activeApplicationId }}</a
              >
            </dd>
          }
          @if (a.expansionSuspendedAtUtc) {
            <dt>Expansion suspended</dt>
            <dd class="bad" data-testid="pi-al-suspended">
              since {{ utc(a.expansionSuspendedAtUtc) }} — {{ a.expansionSuspendedReason }}
            </dd>
          }
          <dt>Baseline policy</dt>
          <dd>
            <code>{{ a.baselinePolicyHash || '—' }}</code>
          </dd>
        </dl>
        @if (a.note) {
          <p class="small muted">{{ a.note }}</p>
        }
      </section>

      <section class="panel" aria-labelledby="pi-al-ov-h">
        <h3 id="pi-al-ov-h">Lot multipliers (never above 1.0)</h3>
        @if (a.overlay.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Current overlay">
            <table class="tbl" data-testid="pi-al-overlay">
              <caption class="sr-only">
                Each strategy's current lot multiplier on this account
              </caption>
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Multiplier</th>
                  <th scope="col">Since</th>
                  <th scope="col">Application</th>
                </tr>
              </thead>
              <tbody>
                @for (o of a.overlay; track o.strategyId) {
                  <tr [attr.data-testid]="'pi-al-ov-' + o.strategyId">
                    <th scope="row">
                      {{ o.memberKey }}
                      <span class="small muted">strategy #{{ o.strategyId }}</span>
                    </th>
                    <td [class.bad]="o.lotMultiplier > 1 || o.lotMultiplier < 0">
                      {{ mult(o.lotMultiplier)
                      }}{{
                        o.lotMultiplier > 1 || o.lotMultiplier < 0
                          ? ' — outside [0, 1]: an engine invariant is broken'
                          : ''
                      }}{{ o.lotMultiplier === 0 ? ' (zero target: entries refused)' : '' }}
                    </td>
                    <td>{{ utc(o.effectiveFromUtc) }}</td>
                    <td>
                      <a [routerLink]="['/portfolio-intelligence/applications', o.applicationId]"
                        >#{{ o.applicationId }}</a
                      >
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No overlay: every member runs at its baseline weight (× 1.0).</p>
        }
        @if (members().length) {
          <details>
            <summary>Baseline members ({{ members().length }})</summary>
            <ul class="plain">
              @for (m of members(); track m.strategyId) {
                <li class="small">
                  {{ m.memberKey }} — baseline weight {{ m.baselineWeight ?? '—' }} ·
                  {{ mult(m.multiplier) }}
                </li>
              }
            </ul>
          </details>
        }
        <p class="small">
          <a
            [routerLink]="['/portfolio-intelligence/applications']"
            [queryParams]="{ accountId: a.tradingAccountId }"
            >This account's applications</a
          >
        </p>
      </section>
    }
    @if (ctx.accountId(); as acc) {
      <app-pi-proposal-refusals [accountId]="acc" />
    }

    <app-rs-reason-dialog
      [open]="reverting()"
      title="Revert the change in effect?"
      message="Affects this LIVE account: the allocation the change replaced is restored through the allocation service at the research worker's next cycle. Fills are not undone; open positions keep their exits and stops."
      confirmLabel="Revert"
      tone="danger"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="revert($event)"
      (cancelled)="reverting.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiAllocationPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  protected readonly ctx = inject(PiAccountContext);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.PortfolioAdmin);
  readonly word = REVERT_WORD;
  readonly utc = utc;
  readonly mult = multiplierText;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioAllocation>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly alloc = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly members = computed(() => membersOf(this.alloc()?.members));
  readonly reverting = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), REVERT_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), REVERT_WORD));

  claim(a: PortfolioAllocation): string {
    return claimText(a.claimed, a.capacity);
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('allocation').subscribe((t) => {
        if (t.event?.tradingAccountId == null || t.event.tradingAccountId === this.ctx.accountId())
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.allocation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the allocation.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the allocation.'));
      },
    });
  }

  openRevert(): void {
    this.typed.set('');
    this.error.set(null);
    this.reverting.set(true);
  }

  revert(reason: string): void {
    const id = this.ctx.accountId();
    if (id === null || this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.revertAllocation(id, { reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.reverting.set(false);
          this.notice.set({
            tone: 'warn',
            text: `${r.message || 'Revert queued.'} (application #${r.data})`,
          });
          this.load(true);
        } else if (isVersionConflict(r?.responseCode)) {
          this.reverting.set(false);
          this.notice.set({
            tone: 'warn',
            text: `${r?.message ?? 'Nothing is in effect.'} The allocation was reloaded.`,
          });
          this.load();
        } else if (r?.responseCode === '-202-approval') {
          this.reverting.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused the revert.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the revert.').message);
      },
    });
  }
}
