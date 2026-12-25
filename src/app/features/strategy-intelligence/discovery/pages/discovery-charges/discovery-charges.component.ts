import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, type ParamMap } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  type RkFact,
} from '@shared/components/research-kit';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DqPagerComponent } from '../../components/dq-pager/dq-pager.component';
import { DqResourcesComponent } from '../../components/dq-resources/dq-resources.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { asOfIso, isMonth, monthKey } from '../../model/discovery-logic';
import {
  CHARGE_SOURCE_LABEL,
  RESOURCES,
  asOfInput,
  chargeSourceLabel,
  resourceCell,
  resourceValue,
  sumResources,
  type QueryValue,
  type ResourceKey,
} from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import {
  DISCOVERY_QUEUES,
  type DiscoveryCharge,
  type DiscoveryResource,
} from '../../types/discovery.types';
import { DqListPage } from '../dq-list-page';

const RI = '/research-studio/intelligence';

/**
 * Charges: what was charged to each queue, from which RI ledger row (source kind + unique source key), for which
 * investigation and mandate. One column per resource (compute / tokens / trials / buckets, `.num`, whole counts), the
 * report-only flags as chips, and a sum OVER THE ROWS SHOWN (labelled so — the engine sends no filter total). Filters
 * (`?queue&source&period&investigationId&asOf&page`) are in the URL, so the status page, a report and an admission
 * link here filtered.
 */
@Component({
  selector: 'app-discovery-charges',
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
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    <rk-section
      title="Charges by queue"
      [count]="total()"
      countNoun="charges"
      [hint]="asOfLine() + ' · every search is charged once, from the RI ledger row it names.'"
      [flush]="true"
      testId="dq-ch"
    >
      <ng-container rkToolbar>
        @if (sentAsOf()) {
          <rk-chip tone="warn" size="sm" [label]="'Viewing as known at ' + stamp(sentAsOf())" />
          <button type="button" class="btn btn-sm" (click)="readNow()">Back to now</button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
      </ng-container>
      <form class="filters" (ngSubmit)="apply()" aria-label="Filter charges">
        <label>
          Queue
          <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-ch-queue">
            <option value="">Any</option>
            @for (q of queues; track q) {
              <option [value]="q">{{ q }}</option>
            }
          </select>
        </label>
        <label>
          Source
          <select class="input" name="src" [(ngModel)]="sourceKind" data-testid="dq-ch-source">
            <option value="">Any</option>
            @for (k of sources; track k[0]) {
              <option [value]="k[0]">{{ k[1] }}</option>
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
            data-testid="dq-ch-period"
          />
        </label>
        <label>
          Investigation id
          <input
            class="input"
            name="inv"
            inputmode="numeric"
            [(ngModel)]="investigation"
            data-testid="dq-ch-inv"
          />
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-ch-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="problem" role="alert">{{ problem() }}</span>
        }
      </form>
      <dq-state
        [state]="state()"
        what="the charges"
        emptyText="No charge matches this filter. The ledger pass charges each search made under a mandate to its queue."
        [stale]="stale()"
        [readAt]="readAt()"
        (retry)="load(true)"
      />
      @if (rows().length) {
        <rk-split-view
          [open]="!!selected()"
          [title]="selected() ? selected()!.sourceKey : 'Charge'"
          [eyebrow]="
            selected()
              ? 'Charge #' +
                selected()!.id +
                ' · ' +
                selected()!.queue +
                ' · ' +
                source(selected()!.sourceKind)
              : null
          "
          testId="dq-ch-detail"
          (closed)="selected.set(null)"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Charges table">
            <table class="rk-table" data-testid="dq-ch-table">
              <caption class="sr-only">
                Charges with their ledger source, one column per resource
              </caption>
              <thead>
                <tr>
                  <th scope="col">Charge</th>
                  <th scope="col">Queue</th>
                  <th scope="col">Source</th>
                  <th scope="col">Source key</th>
                  <th scope="col">Instrument</th>
                  @for (d of resources; track d.key) {
                    <th scope="col" class="num" [attr.title]="d.hint">{{ d.label }}</th>
                  }
                  <th scope="col">Investigation</th>
                  <th scope="col">Mandate</th>
                  <th scope="col">Flags</th>
                  <th scope="col">Occurred (UTC)</th>
                  <th scope="col"><span class="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.id) {
                  <tr
                    [attr.data-testid]="'dq-ch-row-' + c.id"
                    [class.rk-row-active]="selected()?.id === c.id"
                  >
                    <td>
                      <a
                        [routerLink]="['/strategy-intelligence/discovery/charges', c.id]"
                        [queryParams]="{ asOf: asOfParam() }"
                        [attr.data-testid]="'dq-ch-link-' + c.id"
                        >#{{ c.id }}</a
                      >
                    </td>
                    <td>{{ c.queue }}</td>
                    <td><rk-chip kind="fact" size="sm" [label]="source(c.sourceKind)" /></td>
                    <td
                      ><code>{{ c.sourceKey }}</code></td
                    >
                    <td>
                      @if (c.symbol) {
                        {{ c.symbol }} {{ c.timeframe }}
                        <span class="muted small">{{ c.outcomeFamily }}</span>
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    @for (d of resources; track d.key) {
                      <td class="num">{{ cell(d.key, c.amount) }}</td>
                    }
                    <td>
                      @if (c.investigationId) {
                        <a [routerLink]="[ri + '/investigations', c.investigationId]"
                          >#{{ c.investigationId }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>
                      @if (c.mandateId) {
                        <a [routerLink]="[ri + '/mandates', c.mandateId]">#{{ c.mandateId }}</a>
                        @if (c.programmeId) {
                          <a
                            class="small"
                            [routerLink]="[ri + '/programmes', c.programmeId]"
                            [attr.data-testid]="'dq-chg-programme-' + c.id"
                            >programme #{{ c.programmeId }}</a
                          >
                        }
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>
                      <span class="chips">
                        @if (c.freshnessReportOnly) {
                          <rk-chip tone="warn" size="sm" label="Freshness report-only" />
                        }
                        @if (c.queueReportOnly) {
                          <rk-chip tone="warn" size="sm" label="Queues in Report mode" />
                        }
                        @if (!c.freshnessReportOnly && !c.queueReportOnly) {
                          <span class="muted">none</span>
                        }
                      </span>
                    </td>
                    <td class="num">{{ stampShort(c.occurredAtUtc) }}</td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        [attr.aria-expanded]="selected()?.id === c.id"
                        (click)="selected.set(c)"
                      >
                        Details<span class="sr-only"> of charge #{{ c.id }}</span>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr data-testid="dq-ch-sum">
                  <th scope="row" colspan="5">Sum over the {{ rows().length }} shown</th>
                  @for (d of resources; track d.key) {
                    <td class="num">{{ cell(d.key, sum()) }}</td>
                  }
                  <td colspan="5"></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div rkDetail>
            @if (selected(); as c) {
              <div class="detail">
                <h4>Amount</h4>
                <dq-resources [r]="c.amount" label="Amount" />
                <rk-fact-grid [facts]="factsOf(c)" [columns]="1" />
                <p>
                  <a
                    [routerLink]="['/strategy-intelligence/discovery/charges', c.id]"
                    [queryParams]="{ asOf: asOfParam() }"
                    >Open charge #{{ c.id }}</a
                  >
                </p>
              </div>
            }
          </div>
        </rk-split-view>
        <dq-pager
          [page]="page()"
          [size]="size"
          [total]="total()"
          noun="charge"
          label="Charge pages"
          [busy]="loading()"
          testId="dq-ch-pager"
          (go)="go($event)"
        />
      }
    </rk-section>
  `,
})
export class DiscoveryChargesPageComponent extends DqListPage<DiscoveryCharge> {
  private readonly api = inject(DiscoveryApiService);
  protected override readonly keys = [
    'queue',
    'source',
    'period',
    'investigationId',
    'asOf',
    'page',
  ] as const;
  protected override readonly what = 'the charges';
  override readonly size = 50;
  readonly queues = DISCOVERY_QUEUES;
  readonly sources = Object.entries(CHARGE_SOURCE_LABEL);
  readonly resources = RESOURCES;
  readonly ri = RI;
  readonly source = chargeSourceLabel;
  readonly cell = (k: ResourceKey, r: DiscoveryResource | null | undefined) =>
    resourceCell(k, resourceValue(r, k));
  readonly sum = computed(() => sumResources(this.rows().map((c) => c.amount)));
  readonly selected = signal<DiscoveryCharge | null>(null);
  queue = '';
  sourceKind = '';
  period = '';
  investigation = '';

  protected override fromParams(m: ParamMap): void {
    this.queue = m.get('queue') ?? '';
    this.sourceKind = m.get('source') ?? '';
    this.period = m.get('period') ?? '';
    this.investigation = m.get('investigationId') ?? '';
    this.asOf = asOfInput(m.get('asOf'));
    this.selected.set(null);
  }

  protected override params(): Record<string, QueryValue> {
    return {
      queue: this.queue,
      source: this.sourceKind,
      period: this.period.trim(),
      investigationId: this.investigation.trim(),
      asOf: asOfIso(this.asOf),
    };
  }

  protected override problemOf(): string | null {
    const p = this.period.trim();
    if (p && !isMonth(p)) return 'The month is yyyy-MM.';
    const i = this.investigation.trim();
    if (i && positiveId(i) === null) return 'The investigation id is a positive whole number.';
    return null;
  }

  protected override fetch() {
    return this.api.charges({
      queue: this.queue || null,
      sourceKind: this.sourceKind || null,
      period: this.period.trim() || null,
      investigationId: positiveId(this.investigation.trim()),
      asOf: asOfIso(this.asOf),
      currentPage: this.page(),
      itemCountPerPage: this.size,
    });
  }

  factsOf(c: DiscoveryCharge): RkFact[] {
    return [
      { label: 'Attribution', value: c.attribution },
      { label: 'Source key', value: c.sourceKey, mono: true },
      { label: 'Outcomes', value: c.outcomesVisible ? 'visible' : 'not visible' },
      ...(c.note ? [{ label: 'Note', value: c.note } as RkFact] : []),
      { label: 'Month', value: monthKey(c.periodStartUtc) },
      { label: 'Occurred', value: this.stamp(c.occurredAtUtc) },
      { label: 'Known', value: this.stamp(c.knownAtUtc) },
    ];
  }
}
