import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DqResourcesComponent } from '../../components/dq-resources/dq-resources.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { asOfIso, monthKey } from '../../model/discovery-logic';
import { asOfInput, chargeSourceLabel } from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryCharge } from '../../types/discovery.types';

const RI = '/research-studio/intelligence';
const DQ = '/strategy-intelligence/discovery';

/**
 * One charge (`GET discovery/charges/{id}?asOf=`): the RI ledger row it attributes (source kind + unique source key),
 * the queue and investigation it is charged to and why, the amount per resource, and the report-only flags. Charges are
 * append-only: `asOf` only decides whether the charge was known then (a charge known later reads hidden / not found).
 * "Read now" drops the as-of; Refresh re-reads quietly.
 */
@Component({
  selector: 'app-discovery-charge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    DqResourcesComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    @if (id === null) {
      <p class="notice notice--warn invalid" role="alert" data-testid="dq-cd-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a charge id.
        <a [routerLink]="dq + '/charges'">All charges</a>
      </p>
    } @else {
      <form
        class="asof-form bar"
        (ngSubmit)="applyAsOf()"
        aria-label="Read the charge as of an instant"
      >
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOfInput"
            data-testid="dq-cd-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Read as of</button>
        <button type="button" class="btn btn-sm" (click)="readNow()" data-testid="dq-cd-now"
          >Read now</button
        >
        @if (asOf) {
          <rk-chip tone="warn" size="sm" [label]="'Viewing as known at ' + stamp(asOf)" />
        }
      </form>
      <dq-state [state]="panel()" skeleton="facts" [count]="9" what="the charge" (retry)="load()" />
      @if (c(); as c) {
        <rk-page-shell
          [trail]="trail()"
          [eyebrow]="'Charge #' + c.id + ' · ' + c.queue + ' queue · ' + source(c.sourceKind)"
          [title]="title()"
          [lede]="c.attribution"
          [facts]="facts()"
          [factColumns]="3"
          [asOf]="readAt()"
          [source]="asOf ? 'known by ' + stamp(asOf) + ' (charges are append-only)' : 'read now'"
          [rail]="true"
          railLabel="Related records"
          testId="dq-cd"
        >
          <ng-container rkStatus>
            <rk-chip kind="fact" [label]="source(c.sourceKind)" />
            @if (c.freshnessReportOnly) {
              <rk-chip tone="warn" label="Freshness report-only" />
            }
            @if (c.queueReportOnly) {
              <rk-chip tone="warn" label="Queues in Report mode" />
            }
          </ng-container>
          <ng-container rkActions>
            <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
          </ng-container>
          <div rkNotice>
            <dq-state [state]="ready" [stale]="stale()" [readAt]="readAt()" (retry)="load(true)" />
          </div>

          <rk-section title="Amount" hint="Charged to the queue, per resource.">
            <dq-resources [r]="c.amount" label="Amount" testId="dq-cd-amount" />
          </rk-section>

          <ng-container rkRail>
            <rk-section title="Related records">
              <ul class="rail-links" data-testid="dq-cd-related">
                <li>
                  <span class="k">Investigation</span>
                  @if (c.investigationId) {
                    <a [routerLink]="[ri + '/investigations', c.investigationId]"
                      >investigation #{{ c.investigationId }}</a
                    >
                  } @else {
                    <span class="muted">none</span>
                  }
                </li>
                <li>
                  <span class="k">Mandate</span>
                  @if (c.mandateId) {
                    <a [routerLink]="[ri + '/mandates', c.mandateId]">mandate #{{ c.mandateId }}</a>
                  } @else {
                    <span class="muted">none</span>
                  }
                </li>
                <li>
                  <span class="k">Programme</span>
                  @if (c.programmeId) {
                    <a
                      [routerLink]="[ri + '/programmes', c.programmeId]"
                      data-testid="dq-programme-link"
                      >programme #{{ c.programmeId }}</a
                    >
                  } @else {
                    <span class="muted">{{ c.mandateId ? 'outside a programme' : 'none' }}</span>
                  }
                </li>
                @if (c.investigationId) {
                  <li>
                    <span class="k">Other charges</span>
                    <a
                      [routerLink]="dq + '/charges'"
                      [queryParams]="{ investigationId: c.investigationId, asOf: asOf }"
                      data-testid="dq-cd-siblings"
                      >every charge of investigation #{{ c.investigationId }}</a
                    >
                  </li>
                }
                @if (c.symbol) {
                  <li>
                    <span class="k">Freshness</span>
                    <a [routerLink]="ri + '/freshness'">{{ c.symbol }} fresh history (RI)</a>
                  </li>
                }
                <li>
                  <span class="k">Report</span>
                  <a
                    [routerLink]="[dq + '/reports/month', month(c.periodStartUtc)]"
                    [queryParams]="{ asOf: asOf }"
                    >{{ month(c.periodStartUtc) }} report</a
                  >
                </li>
              </ul>
            </rk-section>
          </ng-container>
        </rk-page-shell>
      }
    }
  `,
  styles: [
    `
      .bar {
        margin: 0 0 10px;
        justify-content: flex-end;
      }
    `,
  ],
})
export class DiscoveryChargePageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly ri = RI;
  readonly dq = DQ;
  readonly month = monthKey;
  readonly stamp = utcStamp;
  readonly source = chargeSourceLabel;
  readonly ready: PanelState<unknown> = { status: 'ready', data: null, message: null };
  raw = '';
  id: number | null = null;
  asOf: string | null = null;
  asOfInput = '';
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly readAt = signal<string | null>(null);
  readonly state = signal<PanelState<DiscoveryCharge>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly c = computed(() => (this.state().status === 'ready' ? this.state().data : null));

  readonly title = computed(() => {
    const c = this.c();
    if (!c) return 'Charge';
    return (
      c.sourceKey ||
      `${chargeSourceLabel(c.sourceKind)} charge for investigation #${c.investigationId}`
    );
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const c = this.c();
    const out: RkCrumb[] = [{ label: 'All charges', route: DQ + '/charges' }];
    if (!c) return out;
    if (c.investigationId)
      out.push({
        kind: 'Investigation',
        label: `#${c.investigationId}`,
        route: [RI + '/investigations', c.investigationId],
      });
    if (c.mandateId)
      out.push({
        kind: 'Mandate',
        label: `#${c.mandateId}`,
        route: [RI + '/mandates', c.mandateId],
      });
    if (c.programmeId)
      out.push({
        kind: 'Programme',
        label: `#${c.programmeId}`,
        route: [RI + '/programmes', c.programmeId],
      });
    out.push({ kind: 'Charge', label: `#${c.id}` });
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const c = this.c();
    if (!c) return [];
    return [
      { label: 'Ledger source', value: c.sourceKey, mono: true, testId: 'dq-cd-source' },
      { label: 'Source kind', value: chargeSourceLabel(c.sourceKind) },
      { label: 'Queue', value: c.queue },
      {
        label: 'Instrument',
        value: c.symbol ? `${c.symbol} ${c.timeframe ?? ''}`.trim() : null,
        aside: c.outcomeFamily ?? undefined,
        empty: 'none',
      },
      { label: 'Outcomes', value: c.outcomesVisible ? 'visible' : 'not visible' },
      {
        label: 'Freshness',
        value: c.freshnessReportOnly ? 'Report-only' : 'Enforced',
        state: c.freshnessReportOnly
          ? {
              tone: 'warn',
              label: 'Report-only',
              hint: 'Charged while freshness enforcement was off.',
            }
          : { tone: 'ok', label: 'Enforced' },
      },
      {
        label: 'Queues',
        value: c.queueReportOnly ? 'Report mode' : 'Enforced',
        state: c.queueReportOnly
          ? { tone: 'warn', label: 'Report mode' }
          : { tone: 'ok', label: 'Enforced' },
      },
      ...(c.note ? [{ label: 'Note', value: c.note, wide: true } as RkFact] : []),
      { label: 'Month', value: monthKey(c.periodStartUtc) },
      { label: 'Occurred', value: utcStamp(c.occurredAtUtc) },
      { label: 'Known', value: utcStamp(c.knownAtUtc) },
      {
        label: 'Read',
        value: this.asOf
          ? `as known at ${utcStamp(this.asOf)}`
          : `now (read ${utcStamp(this.readAt())})`,
      },
    ];
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    this.asOf = this.route.snapshot.queryParamMap.get('asOf');
    this.asOfInput = asOfInput(this.asOf);
    if (this.id !== null) this.load();
  }

  applyAsOf(): void {
    this.asOf = asOfIso(this.asOfInput);
    void this.router.navigate([], { queryParams: { asOf: this.asOf }, replaceUrl: true });
    this.load();
  }

  readNow(): void {
    this.asOf = null;
    this.asOfInput = '';
    void this.router.navigate([], { queryParams: { asOf: null }, replaceUrl: true });
    this.load();
  }

  load(quiet = false): void {
    if (this.id === null) return;
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.charge(this.id, this.asOf).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the charge.');
        if (keep && next.status !== 'ready') {
          this.stale.set(next.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.state.set(next);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<DiscoveryCharge>(e, 'Could not load the charge.');
        if (keep) {
          this.stale.set(next.message ?? 'Could not load the charge.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
