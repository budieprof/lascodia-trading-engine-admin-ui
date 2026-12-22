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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { REASON_HELP, REASON_LABEL, capacityView, type ReserveView } from '../../model/pi-author';
import { dateInputToIso, utc } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { AccountCapacityDto, CapacityReserveReason } from '../../types/pi-author.types';

/**
 * Unused capacity of one account (FR-P14): the risk capacity left unused, split by its FIVE reasons (deliberate reserve,
 * insufficient evidence, liquidity, conflicting objectives, operational failure) — every reason shown, each reserve with
 * its evidence (counts with their denominator, refusal keys, sample opportunity ids), the evidence that would revisit it,
 * and its expiry. A refusal the engine cannot classify is listed as unclassified, never assigned a reason. It is
 * REPORTED, NEVER SCORED: there is no total, grade or ranking here — nothing rewards allocating everything.
 */
@Component({
  selector: 'app-pi-capacity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .reserve {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      .not-score {
        border-left: 4px solid var(--accent, #2563eb);
        padding: 6px 10px;
      }
    `,
  ],
  template: `
    <div class="panel__head">
      <h3>Unused capacity</h3>
      <app-refresh-button [refreshing]="loading()" (refresh)="load(fresh())" />
    </div>
    @if (view(); as v) {
      <p class="not-score small" role="note" data-testid="pi-cap-not-score">
        <strong>{{ v.notAScore }}</strong>
      </p>
    }

    <form class="filters" (ngSubmit)="load(true)" aria-label="Analyse capacity now">
      <label>
        From (UTC date)
        <input class="input" type="date" name="from" [(ngModel)]="from" data-testid="pi-cap-from" />
      </label>
      <label>
        To (UTC date)
        <input class="input" type="date" name="to" [(ngModel)]="to" data-testid="pi-cap-to" />
      </label>
      <button type="submit" class="btn btn-sm" data-testid="pi-cap-analyse">
        Analyse now (read-only)
      </button>
      @if (fresh()) {
        <button type="button" class="btn btn-sm" (click)="load(false)">Show stored reserves</button>
      }
    </form>

    <app-rs-panel-state [state]="panel()" (retry)="load(fresh())" />

    @if (data(); as d) {
      <p class="small" data-testid="pi-cap-origin">
        @if (d.report; as rep) {
          Computed now, not stored — {{ utc(rep.windowFromUtc) }} → {{ utc(rep.windowToUtc) }}:
          {{ rep.opportunities }} resolved opportunity(ies) of risk demand (each = 1),
          {{ rep.unresolvedOpportunities }} unresolved.
        } @else if (d.stored || d.analysis) {
          Stored by the dependency worker, computed
          {{ utc(d.analysis?.computedAtUtc ?? d.computedAtUtc) }}
          @if (d.analysis; as an) {
            — {{ utc(an.windowFromUtc) }} → {{ utc(an.windowToUtc) }}:
            {{ an.opportunities }} resolved opportunity(ies) of risk demand (each = 1),
            {{ an.unresolvedOpportunities }} unresolved.
          }
        } @else {
          No reserves are stored for this account yet — the worker computes them on its own;
          “Analyse now” shows a read-only result.
        }
      </p>
      @if (view(); as v) {
        @for (b of v.byReason; track b.reason) {
          <section
            class="panel"
            [attr.aria-labelledby]="'pi-cap-r-' + b.reason"
            [attr.data-testid]="'pi-cap-reason-' + b.reason"
          >
            <h4 [id]="'pi-cap-r-' + b.reason">{{ label(b.reason) }} ({{ b.reserves.length }})</h4>
            <p class="small muted">{{ help(b.reason) }}</p>
            @for (r of b.reserves; track r.id) {
              <article class="reserve" [attr.data-testid]="'pi-cap-reserve-' + r.id">
                <p>
                  <strong>{{ amount(r) }}</strong>
                  <span class="small muted">
                    · {{ r.source === 'Policy' ? 'declared by' : 'from the analysis' }}
                    @if (r.policyId) {
                      <a [routerLink]="['/portfolio-intelligence/policies', r.policyId]"
                        >policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                      >
                    }
                    @if (r.strategyId) {
                      ·
                      <a [routerLink]="['/strategies', r.strategyId]"
                        >Strategy #{{ r.strategyId }}</a
                      >
                    }
                  </span>
                </p>
                <p class="small" [attr.data-testid]="'pi-cap-evidence-' + r.id">
                  <strong>Evidence:</strong> {{ r.detail ?? '—' }}
                  @if (r.opportunities !== null) {
                    ({{ r.opportunities }} of {{ r.denominator ?? '—' }} opportunities)
                  }
                </p>
                @if (keys(r).length) {
                  <p class="small">
                    By refusal key:
                    @for (k of keys(r); track k[0]) {
                      <code>{{ k[0] }}</code> {{ k[1] }}{{ $last ? '' : ', ' }}
                    }
                  </p>
                }
                @if (r.sample.length) {
                  <details class="small">
                    <summary>Sample opportunities ({{ r.sample.length }})</summary>
                    <p>
                      <code>{{ r.sample.join(', ') }}</code>
                    </p>
                  </details>
                }
                <p class="small" [attr.data-testid]="'pi-cap-revisit-' + r.id">
                  <strong>Revisit when:</strong> {{ r.revisitEvidence }}
                </p>
                <p class="small" [attr.data-testid]="'pi-cap-expiry-' + r.id">
                  <strong>Expires:</strong> {{ utc(r.expiresAtUtc) }}
                  @if (r.expired) {
                    <span class="pill tone-warn">expired — its assumptions lapsed; revisit</span>
                  }
                </p>
              </article>
            } @empty {
              <p class="small muted">No capacity left unused for this reason.</p>
            }
          </section>
        }
        @if (v.otherReasons.length) {
          <section class="panel" aria-label="Other reasons" data-testid="pi-cap-other">
            <h4>Reasons this console does not know</h4>
            <ul class="small">
              @for (r of v.otherReasons; track r.id) {
                <li>
                  <code>{{ r.reason }}</code> — {{ amount(r) }} · {{ r.detail }}
                </li>
              }
            </ul>
          </section>
        }
        <section
          class="panel"
          aria-labelledby="pi-cap-unclassified-h"
          data-testid="pi-cap-unclassified"
        >
          <h4 id="pi-cap-unclassified-h">Unclassifiable refusals</h4>
          @if (!v.unclassifiedRecorded) {
            <p class="small muted" data-testid="pi-cap-unclassified-none">
              Unclassified refusals: not recorded for this set (stored before the engine kept them).
              The next computation stores them; “Analyse now” lists them read-only.
            </p>
          } @else if (v.unclassifiedTotal === 0) {
            <p class="small">None: every refusal in the window had a classifiable reason key.</p>
          } @else {
            <p class="small">
              {{ v.unclassifiedTotal }} refusal(s) without a classifiable reason — listed, never
              assigned a reason{{
                v.classificationVersion ? ' (' + v.classificationVersion + ')' : ''
              }}:
              @for (k of v.unclassifiedByKey; track k.key) {
                <code>{{ k.key }}</code> × {{ k.count }}{{ $last ? '' : ', ' }}
              }
            </p>
            @if (v.unclassifiedTruncated) {
              <p class="small notice notice--warn" data-testid="pi-cap-unclassified-truncated">
                The engine lists the first {{ v.unclassified.length }} of {{ v.unclassifiedTotal }};
                the counts are complete.
              </p>
            }
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Unclassified refusals">
              <table class="tbl" data-testid="pi-cap-unclassified-table">
                <caption class="sr-only">
                  Refusals the engine could not classify, with why
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Opportunity</th>
                    <th scope="col">Strategy · stage</th>
                    <th scope="col">Reason key</th>
                    <th scope="col">Decision (UTC)</th>
                    <th scope="col">Why unclassified</th>
                  </tr>
                </thead>
                <tbody>
                  @for (u of v.unclassified; track u.opportunityId) {
                    <tr [attr.data-testid]="'pi-cap-unclassified-' + u.opportunityId">
                      <td>
                        <code>{{ u.opportunityId }}</code>
                      </td>
                      <td>
                        {{ u.strategyId ? 'Strategy #' + u.strategyId : '—' }} · {{ u.stage }}
                      </td>
                      <td>
                        <code>{{ u.reasonKey ?? 'none' }}</code>
                        @if (u.normalisedKey && u.normalisedKey !== u.reasonKey) {
                          <span class="muted">
                            → <code>{{ u.normalisedKey }}</code></span
                          >
                        }
                      </td>
                      <td>{{ utc(u.decisionAtUtc) }}</td>
                      <td class="small">{{ u.why }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
        @if (v.notes.length) {
          <ul class="small" data-testid="pi-cap-notes">
            @for (n of v.notes; track $index) {
              <li>{{ n }}</li>
            }
          </ul>
        }
      }
    }
  `,
})
export class PiCapacityPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  from = '';
  to = '';

  readonly fresh = signal(false);
  readonly loading = signal(false);
  readonly state = signal<PanelState<AccountCapacityDto>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly data = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly view = computed(() => capacityView(this.data()));

  ngOnInit(): void {
    this.load(false);
    if (this.activity) {
      const sub = this.activity.changes('capacity').subscribe((t) => {
        if (this.fresh()) return;
        if (t.event?.tradingAccountId != null && t.event.tradingAccountId !== this.ctx.accountId())
          return;
        this.load(false, true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  label(r: CapacityReserveReason): string {
    return REASON_LABEL[r];
  }
  help(r: CapacityReserveReason): string {
    return REASON_HELP[r];
  }
  keys(r: ReserveView): [string, number][] {
    return Object.entries(r.byReasonKey).sort((a, b) => b[1] - a[1]);
  }
  /** The reserve's size in its own units (a share of the account's risk demand), never a score. */
  amount(r: ReserveView): string {
    return r.units === 'shareOfRiskDemand'
      ? `${(r.amount * 100).toFixed(1)} % of the risk demand`
      : `${r.amount} ${r.units}`;
  }

  load(fresh: boolean, quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.fresh.set(fresh);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .capacity(id, {
        fresh,
        fromUtc: fresh ? dateInputToIso(this.from) : null,
        toUtc: fresh ? dateInputToIso(this.to, true) : null,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(envelopeState(r, 'The engine refused the capacity report.', () => false));
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the capacity report.'));
        },
      });
  }
}
