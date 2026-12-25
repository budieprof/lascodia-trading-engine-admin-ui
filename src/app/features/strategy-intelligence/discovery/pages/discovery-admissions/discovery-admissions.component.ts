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

import { DqPagerComponent } from '../../components/dq-pager/dq-pager.component';
import { DqResourcesComponent } from '../../components/dq-resources/dq-resources.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import {
  DqTotalsComponent,
  totalsOf,
  type DqTotalsGroup,
} from '../../components/dq-totals/dq-totals.component';
import { asOfIso, basesOf, isMonth, monthKey } from '../../model/discovery-logic';
import {
  BASIS_SHORT,
  WOULD_REFUSE,
  admissionState,
  asOfInput,
  reservationState,
  resourceCell,
  type QueryValue,
} from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import {
  DISCOVERY_QUEUES,
  type DiscoveryAdmission,
  type DiscoveryAdmissionTotals,
} from '../../types/discovery.types';
import { DqListPage } from '../dq-list-page';

const RI = '/research-studio/intelligence';

/**
 * Admissions: every question the queues classified (Explore / Challenge / Revisit, with the engine's classification
 * reason), admitted or refused — a refused Revisit at framing created NO question and nothing was spent — and the
 * would-refuse records of Report mode. Filters (queue, decision, month, would-refuse, asOf) and the page are in the URL
 * (`?queue&decision&period&wouldRefuse&asOf&page`). A row's Details open the classification, refusal, bases and
 * reservation beside the list; its id opens the full record.
 */
@Component({
  selector: 'app-discovery-admissions',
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
      title="Admissions and refusals"
      [count]="total()"
      countNoun="admissions"
      [hint]="asOfLine() + ' · a refused framing created no question and spent nothing.'"
      [flush]="true"
      testId="dq-adm"
    >
      <ng-container rkToolbar>
        @if (sentAsOf()) {
          <rk-chip tone="warn" size="sm" [label]="'Viewing as known at ' + stamp(sentAsOf())" />
          <button type="button" class="btn btn-sm" (click)="readNow()">Back to now</button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
      </ng-container>
      <form class="filters" (ngSubmit)="apply()" aria-label="Filter admissions">
        <label>
          Queue
          <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-adm-queue">
            <option value="">Any</option>
            @for (q of queues; track q) {
              <option [value]="q">{{ q }}</option>
            }
          </select>
        </label>
        <label>
          Decision
          <select
            class="input"
            name="decision"
            [(ngModel)]="decision"
            data-testid="dq-adm-decision"
          >
            <option value="">Any</option>
            <option value="Admitted">Admitted</option>
            <option value="Refused">Refused</option>
          </select>
        </label>
        <label>
          Month (yyyy-MM)
          <input
            class="input"
            name="period"
            [(ngModel)]="period"
            placeholder="2026-12"
            data-testid="dq-adm-period"
          />
        </label>
        <label class="check">
          <input type="checkbox" name="wr" [(ngModel)]="wouldRefuse" data-testid="dq-adm-wr" />
          Would refuse only
        </label>
        <label>
          RI investigation
          <input
            class="input"
            name="investigationId"
            inputmode="numeric"
            [(ngModel)]="investigationId"
            placeholder="id"
            data-testid="dq-adm-investigation"
          />
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-adm-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="problem" role="alert">{{ problem() }}</span>
        }
      </form>
      <dq-totals [groups]="totalGroups()" noun="admission" testId="dq-adm-totals" />
      <dq-state
        [state]="state()"
        what="the admissions"
        emptyText="No admission matches this filter. The queues record one each time the Director frames or ranks a question."
        [stale]="stale()"
        [readAt]="readAt()"
        (retry)="load(true)"
      />
      @if (rows().length) {
        <rk-split-view
          [open]="!!selected()"
          [title]="selected()?.title ?? 'Admission'"
          [eyebrow]="
            selected()
              ? 'Admission #' + selected()!.id + ' · ' + selected()!.queue + ' queue'
              : null
          "
          testId="dq-adm-detail"
          (closed)="selected.set(null)"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Admissions table">
            <table class="rk-table" data-testid="dq-adm-table">
              <caption class="sr-only"> Admissions, newest first </caption>
              <thead>
                <tr>
                  <th scope="col">Admission</th>
                  <th scope="col">Queue</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Source</th>
                  <th scope="col">Reservation</th>
                  <th scope="col" class="num">Reserved compute</th>
                  <th scope="col">Research</th>
                  <th scope="col">Known (UTC)</th>
                  <th scope="col"><span class="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                @for (a of rows(); track a.id) {
                  <tr
                    [attr.data-testid]="'dq-adm-row-' + a.id"
                    [class.rk-row-active]="selected()?.id === a.id"
                  >
                    <td class="name">
                      <a
                        [routerLink]="['/strategy-intelligence/discovery/admissions', a.id]"
                        [queryParams]="{ asOf: asOfParam() }"
                        [attr.data-testid]="'dq-adm-link-' + a.id"
                        >#{{ a.id }}</a
                      >
                      <span class="title">{{ a.title }}</span>
                    </td>
                    <td>
                      {{ a.queue }}
                      @if (a.declaredQueue && a.declaredQueue !== a.queue) {
                        <rk-chip kind="fact" size="sm" key="declared" [label]="a.declaredQueue" />
                      }
                    </td>
                    <td>
                      <span class="chips">
                        <rk-chip [state]="decisionOf(a)" size="sm" />
                        @if (a.wouldRefuse) {
                          <rk-chip [state]="wouldRefuseChip" size="sm" />
                        }
                      </span>
                    </td>
                    <td>{{ a.source }}</td>
                    <td><rk-chip [state]="reservationOf(a)" size="sm" /></td>
                    <td class="num">{{ compute(a) }}</td>
                    <td class="links">
                      @if (a.questionId) {
                        <a [routerLink]="[ri + '/questions', a.questionId]"
                          >question #{{ a.questionId }}</a
                        >
                      }
                      @if (a.investigationId) {
                        <a [routerLink]="[ri + '/investigations', a.investigationId]"
                          >investigation #{{ a.investigationId }}</a
                        >
                        <a
                          [routerLink]="['/strategy-intelligence/discovery/outcomes']"
                          [queryParams]="{ investigationId: a.investigationId, asOf: asOfParam() }"
                          [attr.data-testid]="'dq-adm-outcome-link-' + a.id"
                          >its outcome</a
                        >
                      }
                      @if (a.priorInvestigationId) {
                        <a [routerLink]="[ri + '/investigations', a.priorInvestigationId]"
                          >revisits #{{ a.priorInvestigationId }}</a
                        >
                      }
                      @if (!a.questionId && !a.investigationId && !a.priorInvestigationId) {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="num">{{ stampShort(a.knownAtUtc) }}</td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        [attr.aria-expanded]="selected()?.id === a.id"
                        (click)="selected.set(a)"
                      >
                        Details<span class="sr-only"> of admission #{{ a.id }}</span>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div rkDetail>
            @if (selected(); as a) {
              <div class="detail">
                <span class="chips">
                  <rk-chip [state]="decisionOf(a)" />
                  @if (a.wouldRefuse) {
                    <rk-chip [state]="wouldRefuseChip" />
                  }
                </span>
                <h4>Why this queue</h4>
                <p>{{ a.classificationReason }}</p>
                @if (a.refusalReason) {
                  <p class="notice notice--info" role="note">{{ a.refusalReason }}</p>
                }
                @if (basesSummary(a); as b) {
                  <p class="small">Revisit bases: {{ b }}</p>
                }
                <rk-fact-grid [facts]="factsOf(a)" [columns]="2" />
                <h4>Reserved</h4>
                <dq-resources [r]="a.reserved" label="Reserved" />
                <p>
                  <a
                    [routerLink]="['/strategy-intelligence/discovery/admissions', a.id]"
                    [queryParams]="{ asOf: asOfParam() }"
                    >Open admission #{{ a.id }}</a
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
          noun="admission"
          label="Admission pages"
          [busy]="loading()"
          testId="dq-adm-pager"
          (go)="go($event)"
        />
      }
    </rk-section>
  `,
})
export class DiscoveryAdmissionsPageComponent extends DqListPage<DiscoveryAdmission> {
  private readonly api = inject(DiscoveryApiService);
  protected override readonly keys = [
    'queue',
    'decision',
    'period',
    'wouldRefuse',
    'investigationId',
    'asOf',
    'page',
  ] as const;
  protected override readonly what = 'the admissions';
  override readonly size = 50;
  readonly queues = DISCOVERY_QUEUES;
  readonly ri = RI;
  readonly wouldRefuseChip = WOULD_REFUSE;
  readonly decisionOf = (a: DiscoveryAdmission) => admissionState(a.decision);
  readonly reservationOf = (a: DiscoveryAdmission) => reservationState(a.reservationState);
  readonly compute = (a: DiscoveryAdmission) =>
    resourceCell('computeSeconds', a.reserved?.computeSeconds ?? null);
  readonly selected = signal<DiscoveryAdmission | null>(null);
  queue = '';
  decision = '';
  period = '';
  wouldRefuse = false;
  /** UX gaps 2026-12-23: only one RI investigation's admissions (`?investigationId`). */
  investigationId = '';

  /** The engine's per-decision / per-queue totals over the filtered set (never this page). */
  readonly totalGroups = computed<DqTotalsGroup[]>(() => {
    const t = this.totals() as DiscoveryAdmissionTotals | null;
    if (!t) return [];
    return [
      {
        title: 'Decision',
        items: totalsOf(
          t.byDecision,
          ['Admitted', 'Refused'],
          (k) => k,
          (k) => this.withFilter('decision', k),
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
      {
        title: 'Report mode',
        items: [
          {
            key: 'wouldRefuse',
            label: 'Would refuse',
            n: t.wouldRefuse,
            queryParams: this.withFilter('wouldRefuse', true),
          },
        ],
      },
    ];
  });

  protected override fromParams(m: ParamMap): void {
    this.queue = m.get('queue') ?? '';
    this.decision = m.get('decision') ?? '';
    this.period = m.get('period') ?? '';
    this.wouldRefuse = m.get('wouldRefuse') === 'true';
    this.investigationId = m.get('investigationId') ?? '';
    this.asOf = asOfInput(m.get('asOf'));
    this.selected.set(null);
  }

  protected override params(): Record<string, QueryValue> {
    return {
      queue: this.queue,
      decision: this.decision,
      period: this.period.trim(),
      wouldRefuse: this.wouldRefuse,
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
    return this.api.admissions({
      queue: this.queue || null,
      decision: this.decision || null,
      period: this.period.trim() || null,
      wouldRefuse: this.wouldRefuse ? true : null,
      investigationId: this.investigationId.trim() ? Number(this.investigationId.trim()) : null,
      asOf: asOfIso(this.asOf),
      currentPage: this.page(),
      itemCountPerPage: this.size,
    });
  }

  basesSummary(a: DiscoveryAdmission): string | null {
    const b = basesOf(a.bases);
    if (!b.length) return null;
    const ok = b.filter((x) => x.verified);
    return `${ok.length} of ${b.length} verified${ok.length ? ` (${ok.map((x) => BASIS_SHORT[x.basis] ?? x.basis).join(', ')})` : ''}`;
  }

  factsOf(a: DiscoveryAdmission): RkFact[] {
    return [
      {
        label: 'Queue',
        value: a.queue,
        aside: a.declaredQueue ? `declared ${a.declaredQueue}` : undefined,
      },
      { label: 'Source', value: a.source },
      { label: 'Mode', value: a.mode },
      { label: 'Month · policy', value: `${monthKey(a.periodStartUtc)} · v${a.policyVersion}` },
      {
        label: 'Mandate',
        value: a.mandateId ? `mandate #${a.mandateId}` : null,
        route: a.mandateId ? [RI + '/mandates', a.mandateId] : undefined,
        empty: 'none',
      },
      {
        label: 'Programme',
        value: a.programmeId ? `programme #${a.programmeId}` : null,
        route: a.programmeId ? [RI + '/programmes', a.programmeId] : undefined,
        empty: a.mandateId ? 'outside a programme' : 'none',
      },
      { label: 'Actor', value: a.actor, mono: true },
      { label: 'Known', value: this.stamp(a.knownAtUtc) },
    ];
  }
}
