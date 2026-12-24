import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { LOADING } from '@features/research-studio/model/panel-state';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RkSegmentedComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  shortSha,
  utcStamp,
  type RkFact,
  type RkSegment,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import { coalitionsTable, sharesOption, sharesTable } from '../../model/lab-charts';
import {
  asPanel,
  concerns,
  efficiencyState,
  labEnvelope,
  labFailure,
  rText,
  sharesByLoss,
  stageState,
  type LabState,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService } from '../../services/lab-context.service';
import { LabInvestigationContext } from '../../services/lab-investigation-context';
import type { LabAttribution, LabCoalition, LabSection } from '../../types/lab.types';

/** Which permission each composed section is filtered by at read time (plan §5.9). */
const SECTION_KEYS = {
  executionChains: 'smx.read',
  portfolioDivergence: 'portfolio.read',
  crossInvestigation: 'smx.read',
  sdComparison: 'sd.read',
  handoff: 'sd.read',
} as const;

/** The SD trade comparison reference as a console route (`…designs/{a}/compare/{b}?fromUtc&toUtc`), when it parses. */
export function sdCompareRoute(
  ref: string,
): { route: (string | number)[]; queryParams: Record<string, string> } | null {
  const m = /designs\/(\d+)\/compare\/(\d+)(?:\?(.*))?$/.exec(ref);
  if (!m) return null;
  const q = new URLSearchParams(m[3] ?? '');
  const queryParams: Record<string, string> = {};
  const from = q.get('fromUtc') ?? q.get('from');
  const to = q.get('toUtc') ?? q.get('to');
  if (from) queryParams['from'] = from;
  if (to) queryParams['to'] = to;
  return {
    route: ['/research-studio/builder', Number(m[1]), 'compare', Number(m[2])],
    queryParams,
  };
}

/**
 * Investigation · Attribution (plan §5.12, §5.3): the exact Shapley share of each execution step with its order-sensitivity
 * range, the interaction residual and the efficiency error, the first loss point on a timeline with its displaced-trade
 * chain, the 2ⁿ coalition replays (each a recorded trial), and the linked SX-5 / PI / SX-6 / SD records — a section the
 * caller may not see is labelled hidden, never shown as empty. The laboratory never assigns a cause to a live strategy:
 * the SX-6 investigation's cause is shown as SX-6's.
 */
@Component({
  selector: 'app-lab-attribution',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkSectionComponent,
    RkSegmentedComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../../discovery/styles/sd.scss',
    '../../styles/lab.scss',
  ],
  template: `
    @if (c.investigation(); as inv) {
      @if (!inv.attributionIds.length) {
        <rk-state
          status="empty"
          emptyText="This investigation has no attribution. A failure attribution is made for a no-survivor campaign's best rejected finalist, or when a mandate asks for one."
          testId="lab-attr-none"
        />
      } @else {
        @if (inv.attributionIds.length > 1) {
          <rk-segmented
            label="Attribution"
            [options]="choices()"
            [value]="String(selected())"
            (valueChange)="pickAttribution($event)"
            testId="lab-attr-pick"
          />
        }
        @let s = state();
        @if (s.status === 'unavailable') {
          <rk-state status="unavailable" [message]="s.message" testId="lab-unavailable" />
        } @else if (s.status === 'loading') {
          <rk-skeleton shape="facts" [count]="8" label="Loading the attribution…" />
        } @else if (a(); as at) {
          @if (at.refusal; as r) {
            <p class="notice notice--bad" role="status" data-testid="lab-attr-refusal">
              <span
                ><strong>Refused</strong>
                @if (r.code) {
                  (<code>{{ r.code }}</code
                  >)
                }
                : {{ r.reason }}</span
              >
            </p>
          }
          @if (at.missing.length) {
            <p class="notice notice--warn" role="status" data-testid="lab-attr-missing">
              <span
                ><strong>Not every step could take part.</strong>
                @for (m of at.missing; track m.id; let last = $last) {
                  <code>{{ m.id }}</code> held {{ m.heldAt ?? 'at a fixed level'
                  }}{{ m.reason ? ' — ' + m.reason : '' }}{{ last ? '.' : '; ' }}
                }
                Their effect is in no share.</span
              >
            </p>
          }

          <rk-section title="What was attributed" testId="lab-attr-facts">
            <div class="body-pad">
              <rk-fact-grid [facts]="facts()" [columns]="4" />
            </div>
          </rk-section>

          <rk-section
            title="Where the value went"
            hint="Exact Shapley shares over every coalition — each step's share cannot depend on the order the steps were listed."
            testId="lab-attr-shares"
          >
            <div class="body-pad">
              <div class="chips-grid">
                <rk-chip [state]="efficiency()" testId="lab-attr-efficiency" />
                <rk-chip
                  kind="fact"
                  [label]="'Interaction residual ' + r(at.interactionResidual, true)"
                  testId="lab-attr-residual"
                  hint="Total change minus the sum of each step's effect alone: what only steps together explain."
                />
                <rk-chip
                  kind="fact"
                  [label]="'Efficiency error ' + sci(at.efficiencyError)"
                  testId="lab-attr-efficiency-error"
                />
                @if (at.method) {
                  <rk-chip kind="fact" [label]="at.method" [mono]="true" />
                }
              </div>
              @if (at.shares.length) {
                <rk-mini-chart
                  title="Shapley share per step, with its order range"
                  unit="R per opportunity"
                  note="Bar = share; whisker = smallest to largest marginal effect over all orderings"
                  [options]="sharesOptions()"
                  [table]="sharesTableData()"
                  testId="lab-attr-shares-chart"
                  tableTestId="lab-attr-shares-table"
                  rowTestIdPrefix="lab-attr-share"
                />
                <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Shares table">
                  <table class="rk-table" data-testid="lab-attr-shares-rows">
                    <caption class="sr-only">
                      Shares, largest loss first
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Step</th>
                        <th scope="col" class="num">Share (R)</th>
                        <th scope="col" class="num">Order range (R)</th>
                        <th scope="col" class="num">Alone (R)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (sh of byLoss(); track sh.player) {
                        <tr [attr.data-testid]="'lab-share-' + sh.player">
                          <th scope="row">
                            <code>{{ sh.player }}</code>
                          </th>
                          <td class="num">{{ r(sh.value, true) }}</td>
                          <td class="num">
                            {{ r(sh.minMarginal, true) }} to {{ r(sh.maxMarginal, true) }}
                          </td>
                          <td class="num">{{ r(sh.singleStep, true) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="muted">No share was recorded{{ at.refusal ? ' (refused)' : '' }}.</p>
              }
            </div>
          </rk-section>

          <rk-section title="First loss point" testId="lab-attr-first-loss">
            <div class="body-pad">
              @if (at.firstLoss; as fl) {
                <p class="m0">
                  <rk-chip [state]="stage()" testId="lab-attr-stage" />
                  @if (fl.responsibleStep) {
                    — the step with the largest loss at the first divergence:
                    <code data-testid="lab-attr-responsible">{{ fl.responsibleStep }}</code>
                  }
                  @if (at.knownRuleMatch !== null) {
                    <rk-chip [state]="knownRule()" size="sm" testId="lab-attr-known-rule" />
                  }
                </p>
                @if (fl.rule) {
                  <p class="side">Rule: {{ fl.rule }}</p>
                }
                <rk-timeline
                  [items]="timeline()"
                  emptyText="No divergence between the idealised and realistic runs."
                />
                @if (fl.residual !== null) {
                  <p class="side" data-testid="lab-attr-chain-residual">
                    Labelled residual {{ r(fl.residual, true) }} ·
                    {{
                      fl.residualExplained ? 'explained by the chain' : 'not explained by the chain'
                    }}
                    @if (fl.unmatchedLabels.length) {
                      · unmatched: {{ fl.unmatchedLabels.join(', ') }}
                    }
                  </p>
                }
              } @else {
                <p class="muted m0">Not recorded.</p>
              }
            </div>
          </rk-section>

          <rk-section
            title="Linked records"
            hint="Read by id; the laboratory re-derives none of them. Each is filtered by its own permission."
            testId="lab-attr-links"
          >
            <div class="body-pad pair-auto">
              <div data-testid="lab-link-chains">
                <h4 class="m0 small">Execution chains (SX-5)</h4>
                @switch (at.links.executionChains.state) {
                  @case ('hidden') {
                    <rk-chip [state]="hidden('executionChains')" size="sm" />
                  }
                  @case ('none') {
                    <span class="muted">none — not a handed-off strategy</span>
                  }
                  @case ('visible') {
                    @if (visible(at.links.executionChains); as ch) {
                      <p class="m0">
                        {{ ch.chains ?? ch.chainIds.length }} chain(s) · realised costs as of
                        {{ stamp(ch.asOfUtc) }}: spread {{ r(ch.meanSpreadCost) }}, delay
                        {{ r(ch.meanDelayCost) }}, slippage {{ r(ch.meanSlippageCost) }}, commission
                        {{ r(ch.meanCommissionCost) }}
                      </p>
                      <p class="m0 small">
                        @for (id of ch.chainIds.slice(0, 12); track id) {
                          <a [routerLink]="['/strategy-intelligence/execution/chains/by-id', id]"
                            >#{{ id }}</a
                          >
                          {{ ' ' }}
                        }
                      </p>
                    }
                  }
                }
              </div>
              <div data-testid="lab-link-divergence">
                <h4 class="m0 small">Portfolio divergence (PI)</h4>
                @switch (at.links.portfolioDivergence.state) {
                  @case ('hidden') {
                    <rk-chip [state]="hidden('portfolioDivergence')" size="sm" />
                  }
                  @case ('none') {
                    <span class="muted">none</span>
                  }
                  @case ('visible') {
                    <span>{{ idList(visible(at.links.portfolioDivergence)) }}</span>
                  }
                }
              </div>
              <div data-testid="lab-link-cross">
                <h4 class="m0 small">Cross-capability investigation (SX-6)</h4>
                @switch (at.links.crossInvestigation.state) {
                  @case ('hidden') {
                    <rk-chip [state]="hidden('crossInvestigation')" size="sm" />
                  }
                  @case ('none') {
                    <span class="muted">none</span>
                  }
                  @case ('visible') {
                    @if (visible(at.links.crossInvestigation); as x) {
                      <p class="m0">
                        @if (x.investigationId) {
                          <a
                            [routerLink]="[
                              '/strategy-intelligence/investigations',
                              x.investigationId,
                            ]"
                            >SX-6 investigation #{{ x.investigationId }}</a
                          >
                        }
                        — its cause: <strong>{{ x.cause ?? 'not sent' }}</strong>
                      </p>
                      @if (x.summary) {
                        <p class="side">{{ x.summary }}</p>
                      }
                      <p class="side">
                        The cause is SX-6's; the laboratory assigns none to a live strategy.
                      </p>
                    }
                  }
                }
              </div>
              <div data-testid="lab-link-sd">
                <h4 class="m0 small">Trade comparison and handoff (SD)</h4>
                @switch (at.links.sdComparison.state) {
                  @case ('hidden') {
                    <rk-chip [state]="hidden('sdComparison')" size="sm" />
                  }
                  @case ('none') {
                    <span class="muted">no comparison</span>
                  }
                  @case ('visible') {
                    @if (compareLink(); as cl) {
                      <a
                        [routerLink]="cl.route"
                        [queryParams]="cl.queryParams"
                        data-testid="lab-link-sd-compare"
                        >Idealised vs realistic revision</a
                      >
                    } @else {
                      <code>{{ visible(at.links.sdComparison) }}</code>
                    }
                  }
                }
                @switch (at.links.handoff.state) {
                  @case ('hidden') {
                    <div><rk-chip [state]="hidden('handoff')" size="sm" /></div>
                  }
                  @case ('visible') {
                    <div class="small">Discovery handoff #{{ visible(at.links.handoff) }}</div>
                  }
                }
              </div>
            </div>
          </rk-section>

          <rk-section
            title="Coalition replays"
            [count]="coalitionRows().length || null"
            countNoun="coalitions"
            hint="Every combination of steps, each a full-path replay recorded as a trial before its result returned."
            testId="lab-attr-coalitions"
          >
            <div class="body-pad">
              @let cs = coalitions();
              @if (cs.status === 'ready') {
                <rk-mini-chart
                  title="Value per coalition"
                  unit="R per opportunity"
                  note="Same eligible opportunities and reference risk in every coalition"
                  [table]="coalitionTable()"
                  [startOnTable]="true"
                  testId="lab-attr-coalition-chart"
                  tableTestId="lab-attr-coalition-table"
                  rowTestIdPrefix="lab-attr-coalition"
                />
              } @else if (cs.status === 'unavailable') {
                <rk-state status="unavailable" [message]="cs.message" [compact]="true" />
              } @else {
                <rk-state
                  [panel]="coalitionPanel()"
                  [compact]="true"
                  emptyText="No coalition was replayed (the attribution was refused before any trial)."
                  (retry)="loadCoalitions(at.attributionId)"
                />
              }
            </div>
          </rk-section>
        } @else {
          <rk-state [panel]="panel()" (retry)="load()" />
        }
      }
    }
  `,
})
export class LabAttributionTabComponent {
  readonly c = inject(LabInvestigationContext);
  private readonly api = inject(LabApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);
  readonly String = String;

  readonly selected = signal<number | null>(null);
  readonly state = signal<LabState<LabAttribution>>(LOADING);
  readonly coalitions = signal<LabState<LabCoalition[]>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly coalitionPanel = computed(() => asPanel(this.coalitions()));
  readonly a = computed(() => this.state().data);
  readonly coalitionRows = computed(() => this.coalitions().data ?? []);
  readonly coalitionTable = computed(() => coalitionsTable(this.coalitionRows()));

  readonly choices = computed<RkSegment[]>(() =>
    (this.c.investigation()?.attributionIds ?? []).map((id) => ({
      value: String(id),
      label: `#${id}`,
      testId: `lab-attr-pick-${id}`,
    })),
  );

  private readonly dark = computed(() => this.theme.theme() === 'dark');
  readonly sharesOptions = computed(() => sharesOption(this.a()?.shares ?? [], this.dark()));
  readonly sharesTableData = computed(() => sharesTable(this.a()?.shares ?? []));
  readonly byLoss = computed(() => sharesByLoss(this.a()?.shares ?? []));
  readonly efficiency = computed(() => {
    const at = this.a();
    return efficiencyState(
      at?.efficiencyError ?? null,
      at?.efficiencyTolerance ?? null,
      at?.withinTolerance ?? null,
    );
  });
  readonly stage = computed(() => stageState(this.a()?.firstLoss?.stage ?? 'None'));
  readonly knownRule = computed<RkState>(() =>
    this.a()?.knownRuleMatch
      ? { tone: 'ok', label: 'Matches the K1 diagnosis' }
      : { tone: 'bad', label: 'Differs from the K1 diagnosis' },
  );
  readonly compareLink = computed(() => {
    const s = this.a()?.links.sdComparison;
    return s?.state === 'visible' ? sdCompareRoute(s.value) : null;
  });

  readonly facts = computed<RkFact[]>(() => {
    const at = this.a();
    if (!at) return [];
    const total =
      at.total ??
      (at.idealisedValue !== null && at.realisticValue !== null
        ? at.realisticValue - at.idealisedValue
        : null);
    return [
      { label: 'Status', value: at.status, empty: 'not sent' },
      {
        label: 'Design',
        value: at.designId === null ? null : `#${at.designId}`,
        ...(at.designId ? { route: ['/research-studio/builder', at.designId] } : {}),
        aside: at.sourceHash ? `source ${shortSha(at.sourceHash)}` : undefined,
        empty: 'not sent',
      },
      {
        label: 'Development window (UTC)',
        value:
          at.windowFromUtc && at.windowToUtc
            ? `${utcStamp(at.windowFromUtc, false)} – ${utcStamp(at.windowToUtc, false)}`
            : null,
        empty: 'not sent',
      },
      {
        label: 'Interventions',
        value: at.interventionSetVersion,
        mono: true,
        aside: at.grouped ? 'grouped (more than 6)' : `${at.players.length} steps`,
        empty: 'not sent',
      },
      { label: 'Eligible opportunities', value: at.opportunityCount, empty: 'not recorded' },
      { label: 'Reference risk', value: at.referenceRisk, empty: 'not recorded' },
      {
        label: 'Idealised value',
        value: rText(at.idealisedValue),
        aside: 'no costs, signal-bar close',
        testId: 'lab-attr-idealised',
      },
      {
        label: 'Realistic value',
        value: rText(at.realisticValue),
        aside: `total change ${rText(total, true)}`,
        testId: 'lab-attr-realistic',
      },
    ];
  });

  readonly timeline = computed<RkTimelineItem[]>(() => {
    const fl = this.a()?.firstLoss;
    if (!fl) return [];
    const items: RkTimelineItem[] = [];
    if (fl.firstFillDivergenceUtc || fl.firstDivergenceLabel)
      items.push({
        id: 'first',
        at: fl.firstFillDivergenceUtc,
        kind: 'First divergence',
        title: fl.firstDivergenceLabel ?? 'First changed signal or fill',
        tone: 'warn',
        detail:
          [fl.fillDivergenceCause, fl.opportunityId ? `opportunity ${fl.opportunityId}` : null]
            .filter(Boolean)
            .join(' · ') || null,
        testId: 'lab-attr-tl-first',
      });
    fl.chain.forEach((s, i) =>
      items.push({
        id: `chain-${i}`,
        at: s.atUtc,
        kind: 'Displaced',
        title: s.label,
        tone: 'info',
        detail: s.detail,
        testId: `lab-attr-tl-chain-${i}`,
      }),
    );
    return items;
  });

  constructor() {
    // A push about this attribution, or a reconnect, re-reads it; while the hub is down only an unfinished one polls.
    const sub = inject(LabActivityService)
      .changes('attribution')
      .subscribe((t) => {
        if (!this.selected() || !concerns(t, 'lab-attribution', this.selected())) return;
        if (t.cause === 'poll' && this.a()?.status !== 'Running') return;
        this.load();
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    // The selected attribution follows the investigation's ids (and `?attribution=`).
    effect(() => {
      const ids = this.c.investigation()?.attributionIds ?? [];
      untracked(() => {
        if (!ids.length) return;
        const want = Number(this.route.snapshot.queryParamMap.get('attribution'));
        const cur = this.selected();
        const next = ids.includes(want) ? want : cur && ids.includes(cur) ? cur : ids[0];
        if (next !== cur) {
          this.selected.set(next);
          this.load();
        }
      });
    });
  }

  pickAttribution(v: string | null): void {
    const id = Number(v);
    if (!id || id === this.selected()) return;
    this.selected.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { attribution: id },
      replaceUrl: true,
    });
    this.load();
  }

  load(): void {
    const id = this.selected();
    if (!id) return;
    this.state.set(LOADING);
    this.api.attribution(id).subscribe({
      next: (r) =>
        this.state.set(
          labEnvelope(r, 'attribution', 'The engine refused to read the attribution.'),
        ),
      error: (e) =>
        this.state.set(labFailure(e, 'attribution', 'The attribution could not be read.')),
    });
    this.loadCoalitions(id);
  }

  loadCoalitions(id: number): void {
    this.coalitions.set(LOADING);
    this.api.coalitions(id).subscribe({
      next: (r) =>
        this.coalitions.set(
          labEnvelope(r, 'attribution', 'The engine refused to read the coalitions.'),
        ),
      error: (e) =>
        this.coalitions.set(labFailure(e, 'attribution', 'The coalitions could not be read.')),
    });
  }

  visible<T>(s: LabSection<T>): T | null {
    return s.state === 'visible' ? s.value : null;
  }

  hidden(section: keyof typeof SECTION_KEYS): RkState {
    return {
      tone: 'hidden',
      label: 'Hidden from you or does not exist',
      hint: `Shown only to people who hold ${SECTION_KEYS[section]}.`,
    };
  }

  idList(ids: number[] | null): string {
    return ids && ids.length ? ids.map((i) => `#${i}`).join(', ') : 'none';
  }
  r(v: number | null | undefined, sign = false): string {
    return rText(v, sign);
  }
  sci(v: number | null): string {
    return v === null ? 'not recorded' : `${v.toExponential(1)} R`;
  }
  stamp(iso: string | null): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}
