import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  APPLICATION_STATUS_TONE,
  ATTEMPT_OUTCOME_TONE,
  REVOKE_WORD,
  applicationRefusal,
  canRevoke,
  eligibilityView,
  memberChanges,
  multiplierText,
  recheckView,
  refusalOf,
} from '../../model/pi-govern';
import { isVersionConflict, positiveId, typedMatches, utc } from '../../model/pi-logic';
import { docRows } from '../../model/pi-observe';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type {
  PortfolioApplication,
  PortfolioApplicationAttempt,
} from '../../types/pi-govern.types';

/**
 * One PI-6 application (FR-P21 / FR-P22): the member multipliers from → target (never above 1.0), the eligibility, EVERY
 * recheck re-read at apply time and the failure-behaviour outcome, the reconciliation (open positions keep their exits and
 * stops), and every attempt. `portfolio.manage` may revoke it (typed REVOKE): before application nothing changes; an applied
 * change is reverted through the same allocation path — this changes a LIVE account's allocation.
 */
@Component({
  selector: 'app-pi-application',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Application #{{ raw }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a routerLink="/portfolio-intelligence/applications">All applications</a></p>
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="pi-app-notice"
      >
        <span>{{ n.text }}</span>
      </p>
    }
    @if (id === null) {
      <p role="alert" data-testid="pi-app-bad-id">No such application id.</p>
    } @else if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-app-unavailable">
        <strong>Not available yet.</strong> This engine does not serve governed application (PI-6)
        yet.
      </p>
    } @else {
      <app-rs-panel-state
        [state]="panel()"
        (retry)="load()"
        emptyText="The engine returned nothing for this application."
      />
    }
    @if (app(); as a) {
      <section class="panel" aria-labelledby="pi-app-h" data-testid="pi-app-summary">
        <h3 id="pi-app-h">
          {{ a.kind === 'Revert' ? 'Revert' : 'Application of a decision’s change' }}
          <span
            class="pill"
            [class]="'pill tone-' + (tone[a.status] ?? 'muted')"
            data-testid="pi-app-status"
            >{{ a.status }}</span
          >
        </h3>
        <p class="notice notice--warn" role="note" data-testid="pi-app-live">
          <span
            ><strong>Live account #{{ a.tradingAccountId }}:</strong>
            {{
              a.status === 'Applied'
                ? 'this change is IN EFFECT on the account’s allocation.'
                : 'this application changes (or changed) the account’s allocation multipliers.'
            }}
            It never places or closes an order.</span
          >
        </p>
        @if (refusal(); as rf) {
          <p class="notice notice--bad" role="alert" data-testid="pi-app-refusal">
            <span>
              <strong
                >Refused{{ rf.sourceComparison ? ' — by its source comparison' : '' }}:</strong
              >
              {{ rf.text }}
              @if (rf.sourceComparison) {
                <br />Only a Completed comparison whose proposal is a ShadowCandidate can be
                applied; a deferred or insufficient-evidence comparison is a recorded decision,
                never a change.
              }
            </span>
          </p>
        } @else if (a.statusReason) {
          <p>{{ a.statusReason }}</p>
        }
        <dl class="kv">
          <dt>Account</dt>
          <dd>
            <a [routerLink]="['/portfolio-intelligence/accounts', a.tradingAccountId, 'allocation']"
              >#{{ a.tradingAccountId }} allocation</a
            >
          </dd>
          @if (a.decisionId) {
            <dt>Decision</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/decisions', a.decisionId]"
                >#{{ a.decisionId }}</a
              >
            </dd>
          }
          @if (a.revertsApplicationId) {
            <dt>Reverts</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/applications', a.revertsApplicationId]"
                >application #{{ a.revertsApplicationId }}</a
              >
            </dd>
          }
          @if (a.revertedByApplicationId) {
            <dt>Reverted by</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/applications', a.revertedByApplicationId]"
                >application #{{ a.revertedByApplicationId }}</a
              >
            </dd>
          }
          <dt>Trigger</dt>
          <dd>{{ a.trigger }}</dd>
          <dt>Failure</dt>
          <dd data-testid="pi-app-failure">
            {{ a.failureKind === 'None' ? 'none' : a.failureKind }}
          </dd>
          <dt>Claim</dt>
          <dd>
            {{ a.claimBefore.toFixed(4) }} → {{ a.claimAfter.toFixed(4)
            }}{{ a.increasesExposure ? ' · increases exposure' : ' · reduces or keeps exposure' }}
          </dd>
          <dt>Allocation version</dt>
          <dd>{{ a.fromStateVersion }} → {{ a.toStateVersion ?? '—' }}</dd>
          <dt>Proposed · expires</dt>
          <dd>{{ utc(a.proposedAtUtc) }} · {{ utc(a.expiresAtUtc) }}</dd>
          @if (a.appliedAtUtc) {
            <dt>Applied</dt>
            <dd>{{ utc(a.appliedAtUtc) }}</dd>
          }
          @if (a.revokedAtUtc) {
            <dt>Revoked</dt>
            <dd>{{ utc(a.revokedAtUtc) }} by {{ a.revokedBy }}</dd>
          }
        </dl>
        @if (canManage && revocable()) {
          <button
            type="button"
            class="btn btn-sm btn-destructive"
            (click)="openRevoke()"
            data-testid="pi-app-revoke"
          >
            Revoke…
          </button>
        }
      </section>

      <section class="panel" aria-labelledby="pi-app-m-h">
        <h3 id="pi-app-m-h">Allocation multipliers (never above 1.0)</h3>
        @if (changes().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Member multipliers">
            <table class="tbl" data-testid="pi-app-members">
              <caption class="sr-only">
                Each member's lot multiplier from → target
              </caption>
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">From</th>
                  <th scope="col">Target</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                @for (c of changes(); track c.strategyId) {
                  <tr [attr.data-testid]="'pi-app-member-' + c.strategyId">
                    <th scope="row">
                      {{ c.memberKey }}
                      <span class="small muted">strategy #{{ c.strategyId }}</span>
                    </th>
                    <td>{{ mult(c.from) }}</td>
                    <td [class.bad]="c.outOfRange">
                      {{ mult(c.to)
                      }}{{ c.outOfRange ? ' — outside [0, 1]: an engine invariant is broken' : '' }}
                    </td>
                    <td>
                      {{ c.direction }}{{ c.to === 0 ? ' (zero target: entries refused)' : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No member change recorded.</p>
        }
        @if (eligibility(); as e) {
          @if (e.rules.length) {
            <h4>
              Eligibility
              {{ e.eligible === null ? '' : e.eligible ? '— eligible' : '— not eligible' }}
            </h4>
            <ul class="plain" data-testid="pi-app-eligibility">
              @for (r of e.rules; track r.key) {
                <li [class.bad]="!r.met">
                  {{ r.met ? '✓' : '✗' }} {{ r.statement }}
                  <span class="small muted">{{ r.detail }}</span>
                </li>
              }
            </ul>
          }
        }
      </section>

      <section class="panel" aria-labelledby="pi-app-r-h" data-testid="pi-app-rechecks">
        <h3 id="pi-app-r-h">Rechecks at apply time</h3>
        @if (rechecks(); as rv) {
          @if (rv.items.length) {
            <p [class.bad]="rv.passed === false">
              {{
                rv.passed === null
                  ? 'Not checked yet.'
                  : rv.passed
                    ? 'Every recheck passed.'
                    : 'Refused by ' +
                      (rv.failure ?? 'a recheck') +
                      (rv.reason ? ': ' + rv.reason : '')
              }}
            </p>
            @if (rv.response) {
              <p class="small" data-testid="pi-app-response">
                Defined response (FR-P22): {{ rv.response }}
              </p>
            }
            <ol class="plain">
              @for (i of rv.items; track i.key) {
                <li [attr.data-testid]="'pi-app-recheck-' + i.key" [class.bad]="!i.passed">
                  {{ i.passed ? '✓' : '✗' }} {{ i.statement }}
                  <span class="small muted">{{ i.detail }}</span>
                </li>
              }
            </ol>
          } @else {
            <p class="small">No recheck recorded yet (the application has not been attempted).</p>
          }
        }
      </section>

      @if (reconciliation().length) {
        <section class="panel" aria-labelledby="pi-app-rec-h">
          <h3 id="pi-app-rec-h">Reconciliation</h3>
          <p class="small muted">
            Fills are not undone: the affected strategies' open positions keep their exits and
            stops.
          </p>
          <dl class="kv">
            @for (r of reconciliation(); track r.key) {
              <dt>{{ r.key }}</dt>
              <dd class="clip">{{ r.value }}</dd>
            }
          </dl>
        </section>
      }

      <section class="panel" aria-labelledby="pi-app-at-h" data-testid="pi-app-attempts">
        <h3 id="pi-app-at-h">Attempts</h3>
        @for (t of attempts(); track t.id) {
          <details [attr.data-testid]="'pi-app-attempt-' + t.sequence">
            <summary>
              #{{ t.sequence }} {{ utc(t.atUtc) }} —
              <span class="pill" [class]="'pill tone-' + (outcomeTone[t.outcome] ?? 'muted')">{{
                t.outcome
              }}</span>
              {{ t.failureKind !== 'None' ? t.failureKind : '' }} ·
              @if (attemptRefusal(t)?.sourceComparison) {
                <span class="pill tone-bad">source comparison</span>
              }
              <span [attr.data-testid]="'pi-app-attempt-reason-' + t.sequence">{{ t.reason }}</span>
            </summary>
            <p class="small muted">
              Worker {{ t.worker }} · allocation version seen {{ t.stateVersionSeen ?? '—' }}
            </p>
            <ol class="plain">
              @for (i of attemptRechecks(t); track i.key) {
                <li [class.bad]="!i.passed">
                  {{ i.passed ? '✓' : '✗' }} {{ i.statement }}
                  <span class="small muted">{{ i.detail }}</span>
                </li>
              }
            </ol>
          </details>
        } @empty {
          <p class="small">No attempt yet.</p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="revoking()"
      title="Revoke this application?"
      message="Affects a LIVE account: before application nothing changes; an applied change is reverted through the allocation service at the next cycle (open positions keep their exits and stops)."
      confirmLabel="Revoke"
      tone="danger"
      [problems]="confirmProblems()"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="revoke($event)"
      (cancelled)="revoking.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiApplicationPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly word = REVOKE_WORD;
  readonly tone = APPLICATION_STATUS_TONE;
  readonly outcomeTone = ATTEMPT_OUTCOME_TONE;
  readonly utc = utc;
  readonly mult = multiplierText;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioApplication>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly app = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly attemptsState = signal<PortfolioApplicationAttempt[] | null>(null);
  readonly attempts = computed(() => this.attemptsState() ?? this.app()?.attemptLog ?? []);
  readonly changes = computed(() =>
    memberChanges(this.app()?.fromMembers, this.app()?.targetMembers),
  );
  readonly eligibility = computed(() => eligibilityView(this.app()?.eligibility));
  readonly rechecks = computed(() => recheckView(this.app()?.rechecks));
  readonly reconciliation = computed(() => docRows(this.app()?.reconciliation));
  readonly revocable = computed(() =>
    this.app()
      ? canRevoke({ kind: String(this.app()!.kind), status: String(this.app()!.status) })
      : false,
  );
  readonly revoking = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly confirmProblems = computed(() =>
    typedMatches(this.typed(), REVOKE_WORD) ? [] : [`Type ${REVOKE_WORD} to confirm.`],
  );

  readonly refusal = computed(() =>
    this.app()
      ? applicationRefusal({
          status: String(this.app()!.status),
          failureKind: String(this.app()!.failureKind),
          statusReason: this.app()!.statusReason,
        })
      : null,
  );

  attemptRefusal(t: PortfolioApplicationAttempt) {
    return t.outcome === 'Refused' ? refusalOf(t.reason) : null;
  }

  attemptRechecks(t: PortfolioApplicationAttempt) {
    return recheckView(t.rechecks).items;
  }

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('applications').subscribe((t) => {
        if (t.event?.subjectId == null || t.event.subjectId === this.id) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.application(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the application.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the application.'));
      },
    });
    this.api.attempts(this.id).subscribe({
      next: (r) => this.attemptsState.set(r?.status ? (r.data ?? []) : null),
      error: () => this.attemptsState.set(null),
    });
  }

  openRevoke(): void {
    this.typed.set('');
    this.error.set(null);
    this.revoking.set(true);
  }

  revoke(reason: string): void {
    const a = this.app();
    if (!a || this.confirmProblems().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.revoke(a.id, { reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.revoking.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Revoked.' });
          this.load(true);
        } else if (isVersionConflict(r?.responseCode)) {
          this.revoking.set(false);
          this.notice.set({
            tone: 'warn',
            text: `${r?.message ?? 'The application changed.'} It was reloaded.`,
          });
          this.load();
        } else if (r?.responseCode === '-202-approval') {
          this.revoking.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused to revoke the application.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused to revoke the application.').message);
      },
    });
  }
}
