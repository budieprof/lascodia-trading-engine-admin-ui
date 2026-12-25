import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, type ParamMap } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  num,
  type RkFact,
} from '@shared/components/research-kit';

import { DqPagerComponent } from '../../components/dq-pager/dq-pager.component';
import { DqResourcesComponent } from '../../components/dq-resources/dq-resources.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import {
  DqTotalsComponent,
  totalsOf,
  type DqTotalsGroup,
} from '../../components/dq-totals/dq-totals.component';
import { asOfIso, isMonth, monthKey } from '../../model/discovery-logic';
import {
  asOfInput,
  evidenceState,
  outcomeLabel,
  outcomeState,
  resourceCell,
  type QueryValue,
} from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import {
  DISCOVERY_OUTCOME_KINDS,
  DISCOVERY_QUEUES,
  type DiscoveryOutcome,
  type DiscoveryOutcomeTotals,
} from '../../types/discovery.types';
import { DqListPage } from '../dq-list-page';

const RI = '/research-studio/intelligence';
const DQ = '/strategy-intelligence/discovery';
const DOSSIER = '/strategy-intelligence/dossier/strategies';

/**
 * Outcomes: one row per ENDED investigation — what it concluded (negative and inconclusive results are valid outcomes,
 * kept and never red), its evidence state, variants, attempts and what it spent, and the strategy it handed off (SX-4
 * dossier first, the strategy page second). Details open the statement, reopen condition, reason, finding, handoff
 * (→ RI deployment), "Check a revisit" and the investigation's charges. Filters (`?queue&kind&period&investigationId&asOf&page`)
 * are in the URL. The per-kind and per-queue counts are the engine's `totals` over the filtered set (engine 52637aa35) —
 * the console never counts across pages.
 */
@Component({
  selector: 'app-discovery-outcomes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    DqPagerComponent,
    DqResourcesComponent,
    DqStateComponent,
    DqTotalsComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    <rk-section
      title="Ended investigations and what they concluded"
      [count]="total()"
      countNoun="outcomes"
      [hint]="asOfLine() + ' · negative and inconclusive results are kept as valid outcomes.'"
      [flush]="true"
      testId="dq-out"
    >
      <ng-container rkToolbar>
        @if (sentAsOf()) {
          <rk-chip tone="warn" size="sm" [label]="'Viewing as known at ' + stamp(sentAsOf())" />
          <button type="button" class="btn btn-sm" (click)="readNow()">Back to now</button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
      </ng-container>
      <form class="filters" (ngSubmit)="apply()" aria-label="Filter outcomes">
        <label>
          Queue
          <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-out-queue">
            <option value="">Any</option>
            @for (q of queues; track q) {
              <option [value]="q">{{ q }}</option>
            }
          </select>
        </label>
        <label>
          Outcome
          <select class="input" name="kind" [(ngModel)]="kind" data-testid="dq-out-kind">
            <option value="">Any</option>
            @for (k of kinds; track k) {
              <option [value]="k">{{ label(k) }}</option>
            }
          </select>
        </label>
        <label>
          Month (yyyy-MM)
          <input
            class="input"
            name="period"
            [(ngModel)]="period"
            placeholder="2026-12"
            data-testid="dq-out-period"
          />
        </label>
        <label>
          RI investigation
          <input
            class="input"
            name="investigationId"
            inputmode="numeric"
            [(ngModel)]="investigationId"
            placeholder="id"
            data-testid="dq-out-investigation"
          />
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-out-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="problem" role="alert">{{ problem() }}</span>
        }
      </form>
      <dq-totals [groups]="totalGroups()" noun="outcome" testId="dq-out-totals" />
      <dq-state
        [state]="state()"
        what="the outcomes"
        emptyText="No investigation ended in this filter. The outcome pass writes one row when an investigation ends."
        [stale]="stale()"
        [readAt]="readAt()"
        (retry)="load(true)"
      />
      @if (rows().length) {
        <rk-split-view
          [open]="!!selected()"
          [title]="selected()?.title ?? 'Outcome'"
          [eyebrow]="
            selected()
              ? 'Investigation #' + selected()!.investigationId + ' · ' + label(selected()!.kind)
              : null
          "
          testId="dq-out-detail"
          (closed)="selected.set(null)"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Outcomes table">
            <table class="rk-table" data-testid="dq-out-table">
              <caption class="sr-only">
                Outcomes of ended investigations, negative results included
              </caption>
              <thead>
                <tr>
                  <th scope="col">Investigation</th>
                  <th scope="col">Queue</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Evidence</th>
                  <th scope="col" class="num">Variants</th>
                  <th scope="col" class="num">Attempts</th>
                  <th scope="col" class="num">Compute spent</th>
                  <th scope="col" class="num">Trials spent</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Ended (UTC)</th>
                  <th scope="col"><span class="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                @for (o of rows(); track o.id) {
                  <tr
                    [attr.data-testid]="'dq-out-row-' + o.id"
                    [class.rk-row-active]="selected()?.id === o.id"
                  >
                    <td class="name">
                      <a
                        [routerLink]="[ri + '/investigations', o.investigationId]"
                        [attr.data-testid]="'dq-out-link-' + o.id"
                        >#{{ o.investigationId }}</a
                      >
                      <span class="title">{{ o.title }}</span>
                    </td>
                    <td>{{ o.queue }}</td>
                    <td><rk-chip [state]="outcome(o.kind)" size="sm" /></td>
                    <td>
                      @if (evidence(o.evidenceState); as e) {
                        <rk-chip [state]="e" size="sm" />
                      } @else {
                        <span class="muted">not sent</span>
                      }
                    </td>
                    <td class="num">{{ n(o.variantsRun) }}</td>
                    <td class="num">{{ n(o.attempts) }}</td>
                    <td class="num">{{ cell('computeSeconds', o.spent.computeSeconds) }}</td>
                    <td class="num">{{ cell('trials', o.spent.trials) }}</td>
                    <td class="links">
                      @if (o.strategyId) {
                        <a
                          [routerLink]="[dossier, o.strategyId]"
                          [queryParams]="{ asOf: asOfParam() }"
                          >strategy #{{ o.strategyId }} dossier</a
                        >
                        <a class="small" [routerLink]="['/strategies', o.strategyId]"
                          >strategy page</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="num">{{ stampShort(o.endedAtUtc) }}</td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        [attr.aria-expanded]="selected()?.id === o.id"
                        (click)="selected.set(o)"
                      >
                        Details<span class="sr-only">
                          of investigation #{{ o.investigationId }}</span
                        >
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div rkDetail>
            @if (selected(); as o) {
              <div class="detail">
                <span class="chips">
                  <rk-chip [state]="outcome(o.kind)" />
                  @if (evidence(o.evidenceState); as e) {
                    <rk-chip [state]="e" />
                  }
                </span>
                @if (o.statement) {
                  <h4>Statement</h4>
                  <p>{{ o.statement }}</p>
                }
                @if (o.reopenCondition) {
                  <h4>Reopen if</h4>
                  <p>{{ o.reopenCondition }}</p>
                }
                @if (o.reason) {
                  <h4>Reason</h4>
                  <p>{{ o.reason }}</p>
                }
                <rk-fact-grid [facts]="factsOf(o)" [columns]="1" />
                <h4>Spent</h4>
                <dq-resources [r]="o.spent" label="Spent" />
                <ul class="rail-links">
                  <li>
                    <a
                      [routerLink]="dq + '/revisit-check'"
                      [queryParams]="{ prior: o.investigationId }"
                      >Check a revisit of #{{ o.investigationId }}</a
                    >
                  </li>
                  <li>
                    <a
                      [routerLink]="dq + '/charges'"
                      [queryParams]="{ investigationId: o.investigationId, asOf: asOfParam() }"
                      >Charges of investigation #{{ o.investigationId }}</a
                    >
                  </li>
                  <li>
                    <a
                      [routerLink]="dq + '/admissions'"
                      [queryParams]="{ investigationId: o.investigationId, asOf: asOfParam() }"
                      data-testid="dq-out-admissions-link"
                      >Admission of investigation #{{ o.investigationId }}</a
                    >
                  </li>
                  @if (o.handoffId) {
                    <li>
                      <a [routerLink]="ri + '/deployment'"
                        >Handoff #{{ o.handoffId }} on RI Deployment</a
                      >
                    </li>
                  }
                </ul>
              </div>
            }
          </div>
        </rk-split-view>
        <dq-pager
          [page]="page()"
          [size]="size"
          [total]="total()"
          noun="outcome"
          label="Outcome pages"
          [busy]="loading()"
          testId="dq-out-pager"
          (go)="go($event)"
        />
      }
    </rk-section>
  `,
})
export class DiscoveryOutcomesPageComponent extends DqListPage<DiscoveryOutcome> {
  private readonly api = inject(DiscoveryApiService);
  protected override readonly keys = [
    'queue',
    'kind',
    'period',
    'investigationId',
    'asOf',
    'page',
  ] as const;
  protected override readonly what = 'the outcomes';
  override readonly size = 50;
  readonly queues = DISCOVERY_QUEUES;
  readonly kinds = DISCOVERY_OUTCOME_KINDS;
  readonly ri = RI;
  readonly dq = DQ;
  readonly dossier = DOSSIER;
  readonly label = outcomeLabel;
  readonly outcome = outcomeState;
  readonly evidence = evidenceState;
  readonly cell = resourceCell;
  readonly n = (v: number | null | undefined) => num(v, 0);
  readonly selected = signal<DiscoveryOutcome | null>(null);
  queue = '';
  kind = '';
  period = '';
  /** UX gaps 2026-12-23: only one RI investigation's outcome (`?investigationId`). */
  investigationId = '';

  /** The engine's per-kind / per-queue totals over the filtered set (never this page). */
  readonly totalGroups = computed<DqTotalsGroup[]>(() => {
    const t = this.totals() as DiscoveryOutcomeTotals | null;
    if (!t) return [];
    return [
      {
        title: 'Outcome',
        items: totalsOf(t.byKind, DISCOVERY_OUTCOME_KINDS, outcomeLabel, (k) =>
          this.withFilter('kind', k),
        ),
      },
      {
        title: 'Queue',
        items: totalsOf(
          t.byQueue,
          DISCOVERY_QUEUES,
          (k) => k,
          (k) => this.withFilter('queue', k),
        ),
      },
    ];
  });

  protected override fromParams(m: ParamMap): void {
    this.queue = m.get('queue') ?? '';
    this.kind = m.get('kind') ?? '';
    this.period = m.get('period') ?? '';
    this.investigationId = m.get('investigationId') ?? '';
    this.asOf = asOfInput(m.get('asOf'));
    this.selected.set(null);
  }

  protected override params(): Record<string, QueryValue> {
    return {
      queue: this.queue,
      kind: this.kind,
      period: this.period.trim(),
      investigationId: this.investigationId.trim(),
      asOf: asOfIso(this.asOf),
    };
  }

  protected override problemOf(): string | null {
    const p = this.period.trim();
    if (p && !isMonth(p)) return 'The month is yyyy-MM.';
    const inv = this.investigationId.trim();
    return inv && !/^[1-9]\d*$/.test(inv) ? 'The investigation is a positive id.' : null;
  }

  protected override fetch() {
    return this.api.outcomes({
      queue: this.queue || null,
      kind: this.kind || null,
      period: this.period.trim() || null,
      investigationId: this.investigationId.trim() ? Number(this.investigationId.trim()) : null,
      asOf: asOfIso(this.asOf),
      currentPage: this.page(),
      itemCountPerPage: this.size,
    });
  }

  factsOf(o: DiscoveryOutcome): RkFact[] {
    return [
      { label: 'Investigation outcome', value: o.investigationOutcome },
      {
        label: 'Question',
        value: o.questionId ? `question #${o.questionId}` : null,
        route: o.questionId ? [RI + '/questions', o.questionId] : undefined,
        empty: 'none',
      },
      {
        label: 'Finding',
        value: o.findingId ? `finding #${o.findingId}` : null,
        route: o.findingId ? [RI + '/findings', o.findingId] : undefined,
        empty: 'none',
      },
      {
        label: 'Handoff',
        value: o.handoffId ? `handoff #${o.handoffId}` : null,
        route: o.handoffId ? RI + '/deployment' : undefined,
        aside: o.handoffId ? 'listed on RI Deployment' : undefined,
        empty: 'none',
      },
      { label: 'Month', value: monthKey(o.periodStartUtc) },
      { label: 'Ended', value: this.stamp(o.endedAtUtc) },
      { label: 'Known', value: this.stamp(o.knownAtUtc) },
    ];
  }
}
