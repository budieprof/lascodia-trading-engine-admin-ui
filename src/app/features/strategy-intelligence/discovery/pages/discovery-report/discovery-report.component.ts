import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DiscoveryReportViewComponent } from '../../components/discovery-report-view/discovery-report-view.component';
import { isMonth, isPolicyChange } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReport } from '../../types/discovery.types';

type Mode =
  | { kind: 'id'; id: number }
  | { kind: 'month'; month: string; asOf: string | null }
  | { kind: 'current' }
  | { kind: 'invalid' };

/** One report: a stored version (`reports/:id`), a month's newest version as of (`reports/month/:month?asOf`), or the month to date. */
@Component({
  selector: 'app-discovery-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent, DiscoveryReportViewComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>{{ title }}</h2>
      <span class="row">
        <a class="small" routerLink="/strategy-intelligence/discovery/reports">All reports</a>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </span>
    </div>
    @if (mode.kind === 'invalid') {
      <div class="notice notice--bad" role="alert" data-testid="dq-rep-invalid">
        <strong>Not found, or not visible to you</strong> — that is not a report id or a yyyy-MM
        month.
      </div>
    } @else {
      <app-rs-panel-state [state]="state()" (retry)="load()" />
      @if (state().data; as r) {
        <app-discovery-report-view [report]="r" />
      }
    }
  `,
})
export class DiscoveryReportPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  mode: Mode = { kind: 'invalid' };
  title = 'Report';
  readonly loading = signal(false);
  readonly state = signal<PanelState<DiscoveryReport>>(LOADING);

  ngOnInit(): void {
    const snap = this.route.snapshot;
    if (snap.data['current'] === true) {
      this.mode = { kind: 'current' };
      this.title = 'Month to date';
    } else if (snap.paramMap.has('month')) {
      const m = snap.paramMap.get('month') ?? '';
      this.mode = isMonth(m)
        ? { kind: 'month', month: m, asOf: snap.queryParamMap.get('asOf') }
        : { kind: 'invalid' };
      this.title = `Report ${m}`;
    } else {
      const id = positiveId(snap.paramMap.get('id'));
      this.mode = id ? { kind: 'id', id } : { kind: 'invalid' };
      this.title = `Report #${snap.paramMap.get('id') ?? ''}`;
    }
    if (this.mode.kind === 'invalid') return;
    this.load();
    if (this.activity && this.mode.kind === 'current') {
      const sub = this.activity.changes().subscribe((t) => {
        // A policy change moves budgets only (the status view): this queue did not change.
        if (!isPolicyChange(t.kind)) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const m = this.mode;
    if (m.kind === 'invalid') return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    const call =
      m.kind === 'id'
        ? this.api.report(m.id)
        : m.kind === 'month'
          ? this.api.reportOfMonth(m.month, m.asOf)
          : this.api.currentReport();
    call.subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the report.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the report.'));
      },
    });
  }
}
