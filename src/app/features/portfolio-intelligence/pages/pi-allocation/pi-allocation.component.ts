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
import {
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  RkStateComponent,
  age,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { REVERT_WORD, claimText, membersOf, multiplierText } from '../../model/pi-govern';
import {
  claimOfCapacity,
  claimShare,
  multiplierBar,
  withUnavailableText,
} from '../../model/pi-govern-view';
import { piRoute, tradingRoute } from '../../model/pi-routes';
import { isVersionConflict, typedBlocked, typedWordProblems, utc } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { conflictText, isConflict } from '../../model/pi-guard';
import { PiActivityService } from '../../services/pi-activity.service';
import { idempotencyKey } from '../../services/pi-author-api.service';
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
    PiStateComponent,
    RefreshButtonComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    RkStateComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scale {
        position: relative;
        display: block;
        height: 8px;
        min-width: 96px;
        border-radius: 4px;
        background: var(--rk-surface-sunken);
      }
      .scale > .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 4px;
        background: var(--rk-series-1, var(--accent));
      }
      .scale > .fill.bad {
        background: var(--rk-tone-bad, var(--loss));
      }
      .scale > .one {
        position: absolute;
        top: -2px;
        bottom: -2px;
        right: 0;
        width: 2px;
        background: var(--text-secondary);
      }
      .flag {
        display: block;
        font-size: 11.5px;
        color: var(--rk-tone-bad, var(--loss));
        font-weight: 600;
      }
      .zero {
        display: block;
        font-size: 11.5px;
        color: var(--rk-tone-warn, var(--warning));
      }
      .foot {
        margin: 8px 14px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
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
    }

    <div class="pi-stack">
      <rk-section
        title="Allocation (live)"
        [level]="3"
        hint="The account's managed allocation: the claim against capacity and every strategy's lot multiplier. Multipliers size the next entries under Enforce — they never place or close an order."
        testId="pi-al-summary"
      >
        <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
        <app-pi-state
          [state]="na(state())"
          shape="kpis"
          [count]="5"
          loadingLabel="Loading the allocation…"
          unavailableTestId="pi-al-unavailable"
          (retry)="load()"
        />
        @if (alloc(); as a) {
          <div class="pi-stack">
            <rk-kpi-strip
              [kpis]="kpis()"
              label="Allocation now"
              [asOf]="readAt()"
              source="engine allocation state"
            />
            @if (a.managed) {
              <p class="notice notice--warn" role="note">
                <span
                  ><strong>Live account:</strong> these multipliers size the account's next entries
                  under Enforce. They never place or close an order.</span
                >
              </p>
            }
            <rk-fact-grid [facts]="facts()" [columns]="3" />
            @if (a.note) {
              <p class="small muted">{{ a.note }}</p>
            }
          </div>
        }
      </rk-section>

      @if (alloc(); as a) {
        <rk-section
          title="Lot multipliers in effect"
          [count]="a.overlay.length"
          countNoun="members"
          hint="Each member's multiplier on a fixed 0–1 scale (1.0 = its full baseline weight). Never above 1.0: a value outside [0, 1] is flagged, never clamped."
          [flush]="a.overlay.length > 0"
        >
          @if (a.overlay.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Lot multipliers table"
            >
              <table class="rk-table" data-testid="pi-al-overlay">
                <caption class="sr-only">
                  Each strategy's current lot multiplier on this account · times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col" class="num">Multiplier</th>
                    <th scope="col">On the 0–1 scale</th>
                    <th scope="col">Since (UTC)</th>
                    <th scope="col">Application</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of a.overlay; track o.strategyId) {
                    @let b = bar(o.lotMultiplier);
                    <tr [attr.data-testid]="'pi-al-ov-' + o.strategyId">
                      <th scope="row">
                        @if (strategy(o.strategyId); as link) {
                          <a [routerLink]="link">{{ o.memberKey }}</a>
                        } @else {
                          {{ o.memberKey }}
                        }
                        <span class="small muted">strategy #{{ o.strategyId }}</span>
                      </th>
                      <td class="num">
                        {{ mult(o.lotMultiplier) }}
                        @if (b?.outOfRange) {
                          <span class="flag">outside [0, 1]: an engine invariant is broken</span>
                        }
                        @if (o.lotMultiplier === 0) {
                          <span class="zero">(zero target: entries refused)</span>
                        }
                      </td>
                      <td>
                        @if (b) {
                          <span
                            class="scale"
                            role="img"
                            [attr.aria-label]="mult(o.lotMultiplier) + ' of a maximum of 1.0'"
                            ><span
                              class="fill"
                              [class.bad]="b.outOfRange"
                              [style.width.%]="b.width"
                            ></span
                            ><span class="one" aria-hidden="true"></span
                          ></span>
                        }
                      </td>
                      <td class="muted">{{ utc(o.effectiveFromUtc) }}</td>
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
            <rk-state
              status="empty"
              [compact]="true"
              title="No overlay: every member runs at its baseline weight (× 1.0)."
            />
          }
        </rk-section>

        <rk-section
          title="Baseline members"
          [count]="members().length"
          countNoun="members"
          hint="The allocation the overlay starts from: each member's baseline weight and its multiplier now."
          [flush]="members().length > 0"
          testId="pi-al-baseline"
        >
          @if (members().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Baseline members table"
            >
              <table class="rk-table">
                <caption class="sr-only"> Baseline members of this account's allocation </caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col" class="num">Baseline weight</th>
                    <th scope="col" class="num">Multiplier now</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of members(); track m.strategyId) {
                    <tr [attr.data-testid]="'pi-al-member-' + m.strategyId">
                      <th scope="row">
                        @if (strategy(m.strategyId); as link) {
                          <a [routerLink]="link">{{ m.memberKey }}</a>
                        } @else {
                          {{ m.memberKey }}
                        }
                      </th>
                      <td class="num">{{ m.baselineWeight ?? 'not recorded' }}</td>
                      <td class="num" [class.bad]="m.outOfRange">
                        {{ mult(m.multiplier) }}
                        @if (m.outOfRange) {
                          <span class="flag">outside [0, 1]</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="The engine listed no baseline member."
            />
          }
          <p class="foot">
            <a
              [routerLink]="['/portfolio-intelligence/applications']"
              [queryParams]="{ accountId: a.tradingAccountId }"
              >This account's applications</a
            >
            ·
            <a routerLink="../authority">Authority (P3)</a>
            ·
            <a routerLink="../objective">Objective &amp; rules</a>
          </p>
        </rk-section>
      }

      @if (ctx.accountId(); as acc) {
        <app-pi-proposal-refusals [accountId]="acc" [refreshKey]="refreshKey()" />
      }
    </div>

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
  readonly readAt = signal<string | null | undefined>(undefined);
  /** Bumped on every page refresh: the embedded "Refused at proposal" section is re-read with the page. */
  readonly refreshKey = signal(0);
  readonly strategy = tradingRoute.strategy;
  readonly bar = multiplierBar;
  readonly na = withUnavailableText;
  readonly alloc = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  /** The allocation's version as read (the revert's `expectedVersion`), or null before a read. */
  readonly allocationVersion = (): number | null => this.alloc()?.version ?? null;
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

  /** The figures of the allocation now — every one from the engine's allocation state, with its unit. */
  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.alloc();
    if (!a) return [];
    const share = claimShare(a.claimed, a.capacity);
    const below = a.overlay.filter((o) => o.lotMultiplier < 1).length;
    return [
      {
        label: 'Claimed of capacity',
        value: share === null ? null : (share * 100).toFixed(1),
        unit: '%',
        caption: claimOfCapacity(a.claimed, a.capacity),
        tone: share !== null && share > 1 ? 'bad' : undefined,
      },
      {
        label: 'Members below 1.0',
        value: below,
        unit: `of ${a.overlay.length} in the overlay`,
        caption: a.overlay.length ? 'reduced by a governed change' : 'no overlay: all at baseline',
      },
      {
        label: 'Allocation version',
        value: a.version,
        unit: 'version',
        caption: a.lastChangedAtUtc ? 'changed ' + age(a.lastChangedAtUtc) : 'never changed',
      },
      {
        label: 'Expansion',
        value: a.expansionSuspendedAtUtc ? 'Suspended' : 'Allowed',
        caption: a.expansionSuspendedAtUtc
          ? 'since ' + utc(a.expansionSuspendedAtUtc)
          : 'no suspension recorded',
        tone: a.expansionSuspendedAtUtc ? 'warn' : undefined,
      },
      {
        label: 'Change in effect',
        value: a.activeApplicationId ? '#' + a.activeApplicationId : 'None',
        caption: a.activeApplicationId
          ? 'live — see the banner above'
          : 'baseline allocation applies',
        tone: a.activeApplicationId ? 'bad' : undefined,
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const a = this.alloc();
    if (!a) return [];
    const f: RkFact[] = [
      {
        label: 'Management',
        value: a.managed
          ? 'Managed by Portfolio Intelligence'
          : 'Not managed (the baseline allocation applies)',
      },
      {
        label: 'Claim against capacity',
        value: claimOfCapacity(a.claimed, a.capacity),
        testId: 'pi-al-claim',
        hint: 'Σ baseline weight × multiplier against Σ baseline weights.',
      },
      {
        label: 'Change in effect',
        value: a.activeApplicationId ? 'Application #' + a.activeApplicationId : null,
        route: piRoute.application(a.activeApplicationId) ?? undefined,
        empty: 'none',
      },
      {
        label: 'Allocation version',
        value: a.version,
        aside: 'last changed ' + utc(a.lastChangedAtUtc),
      },
      {
        label: 'Baseline policy',
        value: a.baselinePolicyHash || null,
        mono: true,
        empty: 'not recorded',
      },
    ];
    if (a.expansionSuspendedAtUtc)
      f.push({
        label: 'Expansion suspended',
        value: `since ${utc(a.expansionSuspendedAtUtc)} — ${a.expansionSuspendedReason ?? 'no reason recorded'}`,
        state: undefined,
        testId: 'pi-al-suspended',
        wide: true,
      });
    return f;
  });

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
    if (!quiet) this.refreshKey.update((k) => k + 1);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.allocation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the allocation.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the allocation.'));
      },
    });
  }

  /** One idempotency key per opening of the confirmation; a retry of the same confirmation reuses it (contract §13). */
  private revertKey: string | null = null;
  /** The allocation's `version` as read when the confirmation opened (`expectedVersion`). */
  private revertVersion: number | null = null;

  openRevert(): void {
    this.typed.set('');
    this.error.set(null);
    this.revertKey = idempotencyKey('console:pi:revert');
    this.revertVersion = this.allocationVersion();
    this.reverting.set(true);
  }

  revert(reason: string): void {
    const id = this.ctx.accountId();
    if (id === null || this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.revertKey ??= idempotencyKey('console:pi:revert');
    const expectedVersion = this.revertVersion ?? this.allocationVersion();
    this.api
      .revertAllocation(id, {
        reason,
        idempotencyKey: this.revertKey,
        ...(expectedVersion === null ? {} : { expectedVersion }),
      })
      .subscribe({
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
            // Stale or nothing in effect any more: stays in the dialog (kit keepOpen + error); the page re-reads quietly.
            this.error.set(conflictText(r));
            this.load(true);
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
          if (isConflict(e)) {
            this.error.set(conflictText(e));
            this.load(true);
          } else this.error.set(writeFailure(e, 'The engine refused the revert.').message);
        },
      });
  }
}
