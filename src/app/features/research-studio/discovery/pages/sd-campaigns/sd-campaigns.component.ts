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

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  STAGE_LABELS,
  STARTING_POINT_LABELS,
  campaignState,
  outcomeState,
} from '../../model/sd-logic';
import { SdActivityService } from '../../services/sd-activity.service';
import { SdApiService } from '../../services/sd-api.service';
import { CAMPAIGN_STATUSES, STARTING_POINTS, type CampaignView } from '../../types/sd.types';

/** The organisation's campaigns (`GET campaigns`, sd.read), newest first, filtered by status and starting point. */
@Component({
  selector: 'app-sd-campaigns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    <rk-page-shell
      eyebrow="Strategy discovery · campaigns"
      title="Campaigns"
      [kpis]="kpis()"
      kpiLabel="Campaigns on this page"
      [asOf]="readAt()"
      source="strategy-discovery/campaigns"
      testId="sd-campaigns"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
        <a class="btn btn-sm btn-primary" routerLink="/research-studio/discover"
          >Start a discovery</a
        >
      </ng-container>
      <p rkLede class="lede">
        Each campaign is one saved investigation: a question, its allowed design choices, controls,
        a budget and a stopping rule. Inside its mandate it advances on its own.
      </p>

      <rk-section
        title="Every campaign"
        [count]="pager()?.totalItemCount ?? null"
        countNoun="campaigns"
        [flush]="rows().length > 0"
      >
        <div rkToolbar class="toolbar">
          <label class="small"
            >Status
            <select
              class="input"
              [(ngModel)]="status"
              (ngModelChange)="page.set(1); load()"
              data-testid="sd-cl-status"
            >
              <option value="">Any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
          <label class="small"
            >Starting point
            <select
              class="input"
              [(ngModel)]="startingPoint"
              (ngModelChange)="page.set(1); load()"
              data-testid="sd-cl-start"
            >
              <option value="">Any</option>
              @for (s of startingPoints; track s) {
                <option [value]="s">{{ spLabel(s) }}</option>
              }
            </select>
          </label>
        </div>
        @if (state().status === 'loading' && !rows().length) {
          <rk-skeleton shape="table" [count]="6" label="Loading campaigns…" />
        } @else if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Campaigns table">
            <table class="rk-table" data-testid="sd-campaign-table">
              <caption class="sr-only">
                Campaigns
              </caption>
              <thead>
                <tr>
                  <th scope="col">Campaign</th>
                  <th scope="col">Market</th>
                  <th scope="col">Starting point</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Status</th>
                  <th scope="col">Outcome</th>
                  <th scope="col" class="num">Attempts</th>
                  <th scope="col" class="num">Families</th>
                  <th scope="col" class="num">Compute</th>
                  <th scope="col">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.campaignId) {
                  <tr [attr.data-testid]="'sd-cl-row-' + c.campaignId">
                    <th scope="row" class="wrap">
                      <a [routerLink]="['/research-studio/campaigns', c.campaignId]"
                        >#{{ c.campaignId }} {{ c.question.title }}</a
                      >
                      <div class="cell-sub">{{ c.question.decision }}</div>
                    </th>
                    <td>{{ c.space.space.symbol }} · {{ c.space.space.chartTimeframe }}</td>
                    <td>{{ spLabel(c.startingPoint) }}</td>
                    <td>{{ stageLabel(c.stage) }}</td>
                    <td><rk-chip [state]="statusState(c.status)" size="sm" /></td>
                    <td><rk-chip [state]="outcome(c.outcome)" size="sm" /></td>
                    <td class="num">
                      {{ c.progress.attempts }}
                      <div class="cell-sub">{{ c.progress.rejected }} rejected</div>
                    </td>
                    <td class="num">{{ c.progress.families }}</td>
                    <td class="num">{{ dur(c.progress.computeSeconds) }}</td>
                    <td>{{ stamp(c.updatedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (pages() > 1) {
            <nav class="pager" aria-label="Campaign pages" style="padding: 0 14px 10px">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span>Page {{ page() }} of {{ pages() }}</span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
              >
                Next
              </button>
            </nav>
          }
        } @else {
          <rk-state
            [panel]="state()"
            emptyText="No campaign yet. A person with sd.campaign, an agent inside a mandate, a schedule or a qualifying event starts one."
            (retry)="load()"
          />
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class SdCampaignsPageComponent implements OnInit {
  private readonly api = inject(SdApiService);
  private readonly activity = inject(SdActivityService);
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = CAMPAIGN_STATUSES;
  readonly startingPoints = STARTING_POINTS;
  status = '';
  startingPoint = '';
  readonly page = signal(1);
  readonly state = signal<PanelState<PagedData<CampaignView>>>(LOADING);
  readonly readAt = signal<string | null>(null);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pager = computed(() => this.state().data?.pager ?? null);
  readonly pages = computed(() => {
    const p = this.pager();
    return p && p.itemCountPerPage > 0
      ? Math.max(1, Math.ceil(p.totalItemCount / p.itemCountPerPage))
      : 1;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.rows();
    if (!r.length) return [];
    const count = (f: (c: CampaignView) => boolean) => r.filter(f).length;
    return [
      {
        label: 'Active',
        value: count((c) => c.status === 'Active'),
        caption: `of ${r.length} shown`,
      },
      {
        label: 'Paused or interrupted',
        value: count((c) => c.status === 'Paused' || c.status === 'Interrupted'),
        caption: `of ${r.length} shown`,
      },
      {
        label: 'Handed off',
        value: count((c) => c.outcome === 'HandedOff'),
        caption: `of ${r.length} shown`,
      },
      {
        label: 'Attempts',
        value: r.reduce((t, c) => t + c.progress.attempts, 0),
        caption: 'summed over the campaigns shown · every one counted',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
    const sub = this.activity.changes('campaigns').subscribe(() => this.load());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(): void {
    this.state.update((s) => (s.data ? s : LOADING));
    this.api
      .campaigns({
        status: this.status,
        startingPoint: this.startingPoint,
        currentPage: this.page(),
        itemCountPerPage: 25,
      })
      .subscribe({
        next: (r) => {
          this.state.set(envelopeState(r, 'The engine refused the list.', (d) => !d.data?.length));
          this.readAt.set(new Date().toISOString());
        },
        error: (e) => this.state.set(failureState(e, 'The campaigns could not be read.')),
      });
  }

  spLabel(s: string): string {
    return STARTING_POINT_LABELS[s] ?? s;
  }
  stageLabel(s: string): string {
    return STAGE_LABELS[s] ?? s;
  }
  statusState(s: string) {
    return campaignState(s);
  }
  outcome(o: string) {
    return outcomeState(o);
  }
  dur(s: number): string {
    return duration(s);
  }
  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}
