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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DiscoveryReportViewComponent } from '../../components/discovery-report-view/discovery-report-view.component';
import {
  DqRegenerateComponent,
  type DqNotice,
} from '../../components/dq-regenerate/dq-regenerate.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { isMonth, isPolicyChange, monthKey } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReport } from '../../types/discovery.types';

type Mode =
  | { kind: 'id'; id: number }
  | { kind: 'month'; month: string; asOf: string | null }
  | { kind: 'current' }
  | { kind: 'invalid' };

const DQ = '/strategy-intelligence/discovery';

/**
 * One report: a stored version (`reports/:id`, immutable), a month's newest version as of (`reports/month/:month?asOf`,
 * the as-of echoed) or the month to date (`reports/current`, built now, NOT stored — the only view that re-reads on the
 * area's realtime tickles). Actions: Refresh, the month's other versions, and — `smx.admin`, a stored month only —
 * Regenerate with its own finished-month confirmation.
 */
@Component({
  selector: 'app-discovery-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    DiscoveryReportViewComponent,
    DqRegenerateComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    @if (mode.kind === 'invalid') {
      <p class="notice notice--warn invalid" role="alert" data-testid="dq-rep-invalid">
        <strong>Not found, or not visible to you</strong> — that is not a report id or a yyyy-MM
        month.
        <a [routerLink]="dq + '/reports'">All reports</a>
      </p>
    } @else {
      <dq-state [state]="panel()" skeleton="kpis" what="the report" (retry)="load()" />
      @if (report(); as r) {
        <app-discovery-report-view
          [report]="r"
          [mode]="viewMode()"
          [asOf]="monthAsOf()"
          [readAt]="readAt()"
        >
          <ng-container dqActions>
            <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
            <a
              class="btn btn-sm"
              [routerLink]="dq + '/reports'"
              [queryParams]="{ month: month(), all: true }"
              data-testid="dq-rep-other-versions"
              >Other versions</a
            >
            @if (mode.kind !== 'current') {
              <dq-regenerate
                label="Regenerate…"
                [defaultMonth]="month()"
                (done)="notice.set($event)"
                (reread)="load(true)"
              />
            }
          </ng-container>
          <div dqNotice>
            <dq-state [state]="ready" [stale]="stale()" [readAt]="readAt()" (retry)="load(true)" />
            @if (notice(); as n) {
              <p
                class="notice"
                [class.notice--ok]="n.tone === 'ok'"
                [class.notice--info]="n.tone === 'info'"
                role="status"
                data-testid="dq-rep-notice"
              >
                <span>{{ n.text }}</span>
                @if (n.id) {
                  <a [routerLink]="[dq + '/reports', n.id]">Open version</a>
                }
              </p>
            }
          </div>
        </app-discovery-report-view>
      }
    }
  `,
})
export class DiscoveryReportPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly dq = DQ;
  readonly ready: PanelState<unknown> = { status: 'ready', data: null, message: null };
  mode: Mode = { kind: 'invalid' };
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly readAt = signal<string | null>(null);
  readonly notice = signal<DqNotice | null>(null);
  readonly state = signal<PanelState<DiscoveryReport>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly report = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly month = computed(() => {
    const r = this.report();
    return r
      ? monthKey(r.report.periodStartUtc)
      : this.mode.kind === 'month'
        ? this.mode.month
        : null;
  });

  viewMode(): 'id' | 'month' | 'current' {
    return this.mode.kind === 'month' ? 'month' : this.mode.kind === 'current' ? 'current' : 'id';
  }

  monthAsOf(): string | null {
    return this.mode.kind === 'month' ? this.mode.asOf : null;
  }

  ngOnInit(): void {
    const snap = this.route.snapshot;
    if (snap.data['current'] === true) {
      this.mode = { kind: 'current' };
    } else if (snap.paramMap.has('month')) {
      const m = snap.paramMap.get('month') ?? '';
      this.mode = isMonth(m)
        ? { kind: 'month', month: m, asOf: snap.queryParamMap.get('asOf') }
        : { kind: 'invalid' };
    } else {
      const id = positiveId(snap.paramMap.get('id'));
      this.mode = id ? { kind: 'id', id } : { kind: 'invalid' };
    }
    if (this.mode.kind === 'invalid') return;
    this.load();
    if (this.activity && this.mode.kind === 'current') {
      const sub = this.activity.changes().subscribe((t) => {
        // A policy change moves budgets only (the status view): the month's report content did not change.
        if (!isPolicyChange(t.kind)) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const m = this.mode;
    if (m.kind === 'invalid') return;
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    const call =
      m.kind === 'id'
        ? this.api.report(m.id)
        : m.kind === 'month'
          ? this.api.reportOfMonth(m.month, m.asOf)
          : this.api.currentReport();
    call.subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the report.');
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
        const next = failureState<DiscoveryReport>(e, 'Could not load the report.');
        if (keep) {
          this.stale.set(next.message ?? 'Could not load the report.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
