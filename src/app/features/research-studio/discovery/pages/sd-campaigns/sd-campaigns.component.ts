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
  shortSha,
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
import { CAMPAIGN_STATUSES, STARTING_POINTS, type CampaignSummary } from '../../types/sd.types';

/**
 * The organisation's campaigns (`GET campaigns`, sd.read), newest first, filtered by status and starting point. The rows
 * are flat summaries: the question (its title as served), the market, the design record and mandate by id (the progress is
 * on the campaign's own page).
 */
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
                  <th scope="col">Question</th>
                  <th scope="col">Starting point</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Status</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Links</th>
                  <th scope="col">Frozen hashes</th>
                  <th scope="col">Created (UTC)</th>
                  <th scope="col">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.campaignId) {
                  <tr [attr.data-testid]="'sd-cl-row-' + c.campaignId">
                    <th scope="row" class="wrap">
                      <a [routerLink]="['/research-studio/campaigns', c.campaignId]"
                        >Campaign #{{ c.campaignId }}</a
                      >
                      <div class="cell-sub">by {{ c.createdByActor }}</div>
                    </th>
                    <td class="wrap">
                      <a [routerLink]="['/research-studio/intelligence/questions', c.questionId]"
                        >{{ c.questionTitle || 'Question #' + c.questionId }}</a
                      >
                      @if (c.symbol) {
                        <div class="cell-sub" [attr.data-testid]="'sd-cl-market-' + c.campaignId">
                          {{ c.symbol }} {{ c.timeframe }}
                        </div>
                      }
                      <div class="cell-sub">
                        <a
                          [routerLink]="['/research-studio/intelligence/designs', c.designRecordId]"
                          >design record #{{ c.designRecordId }}</a
                        >
                        · mandate #{{ c.mandateId }}
                      </div>
                    </td>
                    <td>{{ spLabel(c.startingPoint) }}</td>
                    <td>{{ stageLabel(c.stage) }}</td>
                    <td><rk-chip [state]="statusState(c.status)" size="sm" /></td>
                    <td class="wrap">
                      <rk-chip [state]="outcome(c.outcome)" size="sm" />
                      @if (c.outcomeReason) {
                        <div class="cell-sub">{{ c.outcomeReason }}</div>
                      }
                    </td>
                    <td class="wrap">
                      @if (c.parentStrategyId) {
                        <div>
                          <a [routerLink]="['/strategies', c.parentStrategyId]"
                            >improves strategy #{{ c.parentStrategyId }}</a
                          >
                        </div>
                      }
                      @if (c.forkedFromCampaignId) {
                        <div>
                          <a [routerLink]="['/research-studio/campaigns', c.forkedFromCampaignId]"
                            >forked from #{{ c.forkedFromCampaignId }}</a
                          >
                        </div>
                      }
                      @if (c.portfolioCommissionId) {
                        <div>
                          <a
                            [routerLink]="[
                              '/portfolio-intelligence/commissions',
                              c.portfolioCommissionId,
                            ]"
                            >PI commission #{{ c.portfolioCommissionId }}</a
                          >
                        </div>
                      }
                      @if (c.handedOffStrategyId) {
                        <div>
                          <a [routerLink]="['/strategies', c.handedOffStrategyId]"
                            >handed off → strategy #{{ c.handedOffStrategyId }}</a
                          >
                        </div>
                      }
                      @if (
                        !c.parentStrategyId &&
                        !c.forkedFromCampaignId &&
                        !c.portfolioCommissionId &&
                        !c.handedOffStrategyId
                      ) {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td>
                      <code class="small" [title]="c.designSpaceHash"
                        >space {{ sha(c.designSpaceHash) }}</code
                      >
                      <div class="cell-sub">
                        <code [title]="c.selectionRuleHash"
                          >rule {{ sha(c.selectionRuleHash) }}</code
                        >
                      </div>
                    </td>
                    <td>{{ stamp(c.createdAtUtc) }}</td>
                    <td>
                      {{ stamp(c.updatedAtUtc) }}
                      @if (c.cancelledAtUtc) {
                        <div class="cell-sub">cancelled {{ stamp(c.cancelledAtUtc) }}</div>
                      }
                    </td>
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
  readonly state = signal<PanelState<PagedData<CampaignSummary>>>(LOADING);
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
    const count = (f: (c: CampaignSummary) => boolean) => r.filter(f).length;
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
        label: 'Stopped or returned',
        value: count((c) => c.status === 'Stopped' || c.status === 'Completed'),
        caption: `of ${r.length} shown · a result, counted against the question`,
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
  sha(h: string): string {
    return shortSha(h);
  }
  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}
