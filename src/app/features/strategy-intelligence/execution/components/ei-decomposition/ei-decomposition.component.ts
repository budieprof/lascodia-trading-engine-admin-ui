import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  rkStyleChart,
  type RkChartTable,
  type RkState,
} from '@shared/components/research-kit';

import {
  pairedComponentsChart,
  waterfallChart,
  type WaterfallStep,
} from '../../model/execution-charts';
import {
  barSourceText,
  materialityRows,
  materialityVerdict,
  pctText,
  rateRows,
  reconcile,
} from '../../model/execution-logic';
import {
  COMPONENT_SLOT,
  ENGINE_FLOOR,
  classState,
  componentInUnit,
  meterPct,
  perFillInUnit,
  physicsSorted,
  unitNumber,
  unitText,
  unitWord,
  verdictChecks,
  type EiUnit,
} from '../../model/execution-view';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import type {
  DivergenceComponent,
  DivergencePersistence,
  DivergenceRate,
  MaterialityBars,
} from '../../types/execution.types';
import { EiSegmentedComponent } from '../ei-controls/ei-controls.component';

/** What one decomposition is built from (a stored divergence or the live analysis). */
export interface DecompositionInput {
  classification: string;
  dominant: string | null;
  material: boolean;
  persistent: boolean;
  excessRatio: number | null;
  excessRatioLower?: number | null;
  excessRatioUpper?: number | null;
  comparableFills: number;
  sessions: number;
  decisions: number;
  realisedCostPerFill: number;
  assumedCostPerFill: number;
  components: DivergenceComponent[];
  rates: DivergenceRate[];
  feedFlaggedExcessShare: number | null;
  exactlyReconciled: boolean | null;
  reason: string;
  limitations: string[];
  /** The bars THIS analysis used (engine `thresholds` / `bars`); null = not recorded (a row before the field). */
  thresholds: MaterialityBars | null;
  /** The engine's `routable` (live analysis only); null / absent = not sent. */
  routable?: boolean | null;
  /** The analysis's pip size (UX gaps 2026-12-23); null / absent = not sent (pips come from the components only). */
  pipSize?: number | null;
  /** Which bar decided "persistent" (UX gaps 2026-12-23); null / absent = not recorded. */
  persistence?: DivergencePersistence | null;
}

interface Meter {
  key: 'excess' | 'fills' | 'sessions';
  label: string;
  value: string;
  bar: string;
  met: boolean | null;
  fill: number;
  tick: number | null;
  floorTick: number | null;
  floorText: string | null;
  source: string | null;
}

/**
 * The exact cost decomposition of one strategy on one symbol (FR-X19): the headline verdict RECONCILED with its evidence
 * (each bar's value, its source — plan default / platform / your organisation — the engine floor, and which bar decided;
 * "not recorded" when the analysis carries no bars, never a default); the excess bridge assumed → +component excess →
 * realised in the area's unit (or realised beside assumed); the component table; Σ excess re-added EXACTLY (decimal)
 * against realised − assumed, beside the engine's own check; and the rejection / partial-fill RATES kept apart as
 * hypothetical (no actual fill; never part of the cost).
 */
@Component({
  selector: 'app-ei-decomposition',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent, RkMiniChartComponent, RkSectionComponent, EiSegmentedComponent],
  styleUrls: ['../../styles/ei.scss'],
  styles: [
    `
      .verdict {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .disagrees {
        margin: 0;
        font-size: 12.5px;
        color: var(--rk-tone-warn, var(--text-secondary));
      }
      .reason {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
      }
      .checks {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .checks li {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
        align-items: baseline;
      }
      .checks strong {
        min-width: 7em;
      }
      .meters {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
        gap: 12px 16px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .meter {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
        font-size: 12.5px;
      }
      .meter .lbl {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .meter .fig {
        font-size: 16px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .track {
        position: relative;
        height: 8px;
        border-radius: 4px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
      }
      .track .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 4px;
        background: var(--rk-series-1);
      }
      .track .tick {
        position: absolute;
        top: -4px;
        bottom: -4px;
        width: 2px;
        background: var(--text-primary);
      }
      .track .tick.floor {
        background: var(--text-tertiary);
      }
      .track .ci {
        position: absolute;
        top: 3px;
        height: 2px;
        background: var(--text-primary);
        opacity: 0.6;
      }
      .rates {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .rates li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 4px 10px;
        font-size: 12.5px;
      }
      .rates .track {
        grid-column: 1 / -1;
        height: 6px;
      }
      .rates .track .fill {
        background: var(--rk-tone-neutral);
      }
      details summary {
        cursor: pointer;
        font-size: 12.5px;
      }
      details ul {
        margin: 6px 0 0;
        padding-left: 18px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @let d = data();
    <div class="stack">
      <rk-section
        title="Verdict"
        hint="The engine's verdict, then how the evidence on this page reaches it."
        testId="ei-dec-verdict"
      >
        <div class="verdict">
          <p class="chips">
            <span data-testid="ei-dec-class"><rk-chip [state]="cls()" /></span>
            <!-- the headline "material" comes from the SAME rows as the evidence below (materialityVerdict) -->
            <span data-testid="ei-dec-material"><rk-chip [state]="materialChip()" /></span>
            <span data-testid="ei-dec-persistent"><rk-chip [state]="persistentChip()" /></span>
            @if (routableChip(); as r) {
              <rk-chip [state]="r" />
            }
            @if (d.dominant) {
              <rk-chip kind="fact" key="dominant" [label]="d.dominant" />
            }
          </p>
          @let v = verdict();
          @if (!v.fromTable) {
            <p class="hint" data-testid="ei-dec-verdict-source">
              Materiality as the engine recorded it: the bars it was judged against were not
              recorded with this analysis.
            </p>
          } @else if (v.missed.length) {
            <p class="hint" data-testid="ei-dec-verdict-source">
              Decided by the evidence below:
              @for (m of v.missed; track m.key; let last = $last) {
                {{ m.label.toLowerCase() }} {{ m.value }} against {{ m.bar }}{{ last ? '' : ';' }}
              }
              — not met.
            </p>
          }
          @if (v.disagrees) {
            <p class="disagrees" role="note" data-testid="ei-dec-verdict-disagrees">
              <rk-chip tone="warn" size="sm" label="engine disagrees" />
              The engine recorded this analysis as {{ d.material ? 'material' : 'not material' }};
              on the bars shown with it the evidence says
              {{ v.material ? 'material' : 'not material' }}. The bars in effect now (and the
              engine's floors) are on the status page.
            </p>
          }
          <p class="reason">{{ d.reason }}</p>
          <ul class="checks" data-testid="ei-dec-verdict-check">
            @for (v of checks(); track v.key) {
              <li [attr.data-testid]="'ei-dec-check-' + v.key">
                <strong>{{ v.label }}: {{ v.engine ? 'yes' : 'no' }}</strong>
                @if (v.consistent === false) {
                  <rk-chip tone="warn" size="sm" label="not explained by the recorded bars" />
                } @else if (v.consistent === null) {
                  <rk-chip tone="hidden" size="sm" label="bars not recorded" />
                }
                <span>{{ v.decided }}</span>
              </li>
            }
          </ul>
        </div>
      </rk-section>

      <rk-section
        title="Materiality evidence"
        hint="Each figure against the bar THIS analysis used, with where the bar comes from."
      >
        <ul class="meters" data-testid="ei-dec-materiality">
          @for (m of meters(); track m.key) {
            <li class="meter" [attr.data-testid]="'ei-dec-mat-' + m.key">
              <span class="lbl">{{ m.label }}</span>
              <span class="fig">{{ m.value }}</span>
              <span class="track" aria-hidden="true">
                <span class="fill" [style.width.%]="m.fill"></span>
                @if (m.key === 'excess' && ci(); as c) {
                  <span class="ci" [style.left.%]="c.lo" [style.width.%]="c.hi - c.lo"></span>
                }
                @if (m.tick !== null) {
                  <span class="tick" [style.left.%]="m.tick"></span>
                }
                @if (m.floorTick !== null) {
                  <span class="tick floor" [style.left.%]="m.floorTick"></span>
                }
              </span>
              <span>Bar {{ m.bar }}</span>
              @if (m.floorText) {
                <span class="muted">{{ m.floorText }}</span>
              }
              <span>
                @if (m.met === null) {
                  <rk-chip tone="hidden" size="sm" label="Met: unknown" />
                } @else if (m.met) {
                  <rk-chip tone="ok" size="sm" label="Met" />
                } @else {
                  <rk-chip tone="neutral" size="sm" label="Not met" />
                }
              </span>
            </li>
          }
        </ul>
        <p class="hint" data-testid="ei-dec-bars-note">
          @if (d.thresholds) {
            Bars: the ones this analysis used, each with its source; the engine floor is
            {{ floor.fills }} fills / {{ floor.sessions }} sessions.
          } @else {
            The bars were not recorded with this analysis (it predates them); the engine's verdict
            above is authoritative and no default is assumed.
          }
          {{ d.decisions }} decisions in the window.
          <span data-testid="ei-dec-pip">
            @if (pipSizeText(); as ps) {
              Pip size {{ ps }} (the engine's, for this analysis's chains).
            } @else {
              Pip size not sent: pips come from the engine's per-component figures, else price
              units.
            }
          </span>
          @if (d.feedFlaggedExcessShare !== null) {
            {{ pct(d.feedFlaggedExcessShare) }} of the excess sits on feed-flagged chains.
          }
        </p>
      </rk-section>

      @if (d.components.length) {
        <div class="stack">
          <div class="chips">
            <ei-segmented
              label="View"
              [options]="viewOptions"
              [value]="view()"
              testId="ei-dec-view"
              (changed)="view.set($any($event))"
            />
            @if (unitFell()) {
              <rk-chip
                tone="neutral"
                size="sm"
                [label]="unitWord(prefs.units()) + ' not sent — price units'"
              />
            }
          </div>
          <rk-mini-chart
            [title]="
              view() === 'bridge'
                ? 'From assumed to realised cost, by component'
                : 'Realised beside assumed, by component'
            "
            [unit]="unitWord(unit()) + ' per comparable fill (mean)'"
            [note]="
              view() === 'bridge'
                ? 'Assumed total → + each component’s excess (delay, spread, slippage, commission) → realised total.'
                : 'Solid: realised. Dashed outline: assumed.'
            "
            [options]="chartOptions()"
            [table]="chartTable()"
            height="210px"
            emptyMessage="No comparable fill: no component was measured on both sides."
            testId="ei-dec-chart"
          />
        </div>

        <rk-section
          [title]="'Cost per comparable fill, by component (' + unitWord(unit()) + ')'"
          [flush]="true"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Cost components table">
            <table class="rk-table" data-testid="ei-dec-components">
              <caption class="sr-only">Realised against assumed, mean per comparable fill</caption>
              <thead>
                <tr>
                  <th scope="col">Component</th>
                  <th scope="col" class="num">Fills</th>
                  <th scope="col" class="num">Realised ({{ unitWord(unit()) }})</th>
                  <th scope="col" class="num">Assumed ({{ unitWord(unit()) }})</th>
                  <th scope="col" class="num">Excess ({{ unitWord(unit()) }})</th>
                  <th scope="col" class="num">Realised (price units)</th>
                  <th scope="col" class="num">Assumed (price units)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.component) {
                  <tr [attr.data-testid]="'ei-dec-comp-' + c.component">
                    <th scope="row">
                      {{ c.component }}
                      @if (c.component === d.dominant) {
                        <rk-chip size="sm" tone="accent" label="dominant" />
                      }
                    </th>
                    <td class="num">{{ c.fills }}</td>
                    <td class="num">{{ c.realised }}</td>
                    <td class="num">{{ c.assumed }}</td>
                    <td class="num">{{ c.excess }}</td>
                    <td class="num">{{ c.realisedPrice }}</td>
                    <td class="num">{{ c.assumedPrice }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total per fill</th>
                  <td></td>
                  <td class="num">{{ totals().realised }}</td>
                  <td class="num">{{ totals().assumed }}</td>
                  <td class="num">{{ totals().excess }}</td>
                  <td class="num">{{ d.realisedCostPerFill }}</td>
                  <td class="num">{{ d.assumedCostPerFill }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p class="check pad" role="status" data-testid="ei-dec-reconciliation">
            @if (recon().exact) {
              <rk-chip tone="ok" size="sm" label="Σ excess = realised − assumed, exactly" />
              The components add up exactly: Σ excess {{ recon().sum }} = realised − assumed
              {{ recon().difference }}
              (price units, re-added in decimal).
            } @else {
              <rk-chip tone="bad" size="sm" label="Does not add up" />
              The components do NOT add up: Σ excess {{ recon().sum }} ≠ realised − assumed
              {{ recon().difference }}.
            }
            @if (d.exactlyReconciled !== null) {
              <rk-chip
                kind="fact"
                key="engine"
                [label]="d.exactlyReconciled ? 'exactly reconciled' : 'NOT reconciled'"
              />
            }
          </p>
        </rk-section>
      } @else {
        <rk-section title="Cost per comparable fill, by component">
          <p class="hint">No comparable fill: no component could be measured on both sides.</p>
        </rk-section>
      }

      <rk-section
        title="Rejections and partial fills — hypothetical"
        hint="No actual fill: shown as rates beside the cost (the research assumed zero), never charged as an execution cost."
        testId="ei-dec-rates"
      >
        @if (rates().length) {
          <ul class="rates">
            @for (r of rates(); track r.component) {
              <li [attr.data-testid]="'ei-dec-rate-' + r.component">
                <span
                  ><strong>{{ r.label }}</strong
                  >: {{ r.text }} · assumed {{ r.assumed }}</span
                >
                <rk-chip tone="neutral" size="sm" label="hypothetical" />
                <span class="track" aria-hidden="true"
                  ><span class="fill" [style.width.%]="r.pct"></span
                ></span>
              </li>
            }
          </ul>
        } @else {
          <p class="hint">No rate recorded.</p>
        }
      </rk-section>

      @if (d.limitations.length) {
        <rk-section title="Data limitations" [count]="d.limitations.length" countNoun="limitations">
          <details>
            <summary>What this analysis cannot say</summary>
            <ul>
              @for (l of d.limitations; track $index) {
                <li>{{ l }}</li>
              }
            </ul>
          </details>
        </rk-section>
      }
    </div>
  `,
})
export class EiDecompositionComponent {
  readonly data = input.required<DecompositionInput>();
  readonly prefs = inject(ExecutionPrefsService);
  private readonly theme = inject(ThemeService);
  readonly pct = pctText;
  readonly unitWord = unitWord;
  readonly floor = ENGINE_FLOOR;
  readonly view = signal<'bridge' | 'side'>('bridge');
  readonly viewOptions = [
    { value: 'bridge', label: 'Bridge' },
    { value: 'side', label: 'Side by side' },
  ];
  private readonly dark = computed(() => this.theme.theme() === 'dark');

  readonly cls = computed<RkState>(() => classState(this.data().classification));
  /** The headline verdict from the materiality rows (release fix #42): never "material" above a missed bar. */
  readonly verdict = computed(() =>
    materialityVerdict(materialityRows(this.data(), this.data().thresholds), this.data().material),
  );
  readonly materialChip = computed<RkState>(() => {
    const v = this.verdict();
    if (v.material) return { tone: 'warn', label: 'material' };
    return { tone: 'neutral', label: v.fromTable ? 'not material on these bars' : 'not material' };
  });
  readonly persistentChip = computed<RkState>(() =>
    this.data().persistent
      ? { tone: 'info', label: 'persistent' }
      : { tone: 'neutral', label: 'not persistent' },
  );
  private readonly pip = computed(() => {
    const p = this.data().pipSize;
    return p !== null && p !== undefined && Number.isFinite(p) && p > 0 ? p : null;
  });
  readonly pipSizeText = computed(() => {
    const p = this.pip();
    return p === null ? null : String(p);
  });
  readonly routableChip = computed<RkState | null>(() => {
    const r = this.data().routable;
    if (r === undefined || r === null) return null;
    return r
      ? { tone: 'info', label: 'routable to research' }
      : { tone: 'neutral', label: 'not routable' };
  });
  readonly checks = computed(() => verdictChecks(this.data(), this.data().thresholds));
  readonly recon = computed(() => {
    const d = this.data();
    return reconcile(
      d.components,
      d.realisedCostPerFill,
      d.assumedCostPerFill,
      d.exactlyReconciled,
    );
  });
  readonly rates = computed(() =>
    rateRows(this.data().rates).map((r, i) => ({
      ...r,
      pct: Math.max(0, Math.min(100, (this.data().rates[i]?.rate ?? 0) * 100)),
    })),
  );

  /** The unit drawn: the chosen one when every component carries it, else price units for all (one unit per chart). */
  readonly unit = computed<EiUnit>(() => {
    const u = this.prefs.units();
    if (u === 'price') return u;
    const ok = this.data().components.every(
      (c) =>
        !componentInUnit(c, 'realised', u, this.pip()).fellBack &&
        !componentInUnit(c, 'assumed', u, this.pip()).fellBack,
    );
    return ok ? u : 'price';
  });
  readonly unitFell = computed(() => this.unit() !== this.prefs.units());

  private readonly sorted = computed(() => physicsSorted(this.data().components));

  readonly rows = computed(() => {
    const u = this.unit();
    return this.sorted().map((c) => ({
      component: String(c.component),
      fills: c.fills,
      realised: unitNumber(componentInUnit(c, 'realised', u, this.pip()).value, u),
      assumed: unitNumber(componentInUnit(c, 'assumed', u, this.pip()).value, u),
      excess: unitNumber(componentInUnit(c, 'excess', u, this.pip()).value, u, { signed: true }),
      realisedPrice: String(c.realisedMean),
      assumedPrice: String(c.assumedMean),
    }));
  });

  readonly totals = computed(() => {
    const d = this.data();
    const u = this.unit();
    const r = perFillInUnit(d.components, 'realised', d.realisedCostPerFill, u, this.pip());
    const a = perFillInUnit(d.components, 'assumed', d.assumedCostPerFill, u, this.pip());
    const ex = r.value !== null && a.value !== null ? r.value - a.value : null;
    return {
      realised: unitNumber(r.value, u),
      assumed: unitNumber(a.value, u),
      excess: u === 'price' ? this.recon().difference : unitNumber(ex, u, { signed: true }),
      r,
      a,
    };
  });

  readonly chartOptions = computed(() => {
    const u = this.unit();
    const dark = this.dark();
    if (this.view() === 'side') {
      return rkStyleChart(
        pairedComponentsChart(
          this.sorted().map((c) => ({
            component: String(c.component),
            slot: COMPONENT_SLOT[String(c.component)] ?? 4,
            realised: componentInUnit(c, 'realised', u, this.pip()).value,
            assumed: componentInUnit(c, 'assumed', u, this.pip()).value,
          })),
          dark,
        ),
        dark,
      );
    }
    const t = this.totals();
    const steps: WaterfallStep[] = [
      { name: 'Assumed', value: t.a.value, kind: 'start', text: unitText({ ...t.a, unit: u }) },
      ...this.sorted().map((c) => {
        const x = componentInUnit(c, 'excess', u, this.pip());
        const dom = c.component === this.data().dominant;
        return {
          name: String(c.component),
          value: x.value,
          kind: 'step' as const,
          slot: COMPONENT_SLOT[String(c.component)] ?? 4,
          text: unitText({ ...x, unit: u }, { signed: true }) + (dom ? ' · dominant' : ''),
        };
      }),
      { name: 'Realised', value: t.r.value, kind: 'end', text: unitText({ ...t.r, unit: u }) },
    ];
    return rkStyleChart(waterfallChart(steps, dark), dark);
  });

  readonly chartTable = computed<RkChartTable>(() => {
    const u = unitWord(this.unit());
    const t = this.totals();
    return {
      columns: ['Component', `Realised (${u})`, `Assumed (${u})`, `Excess (${u})`],
      rows: [
        ...this.rows().map((r) => [r.component, r.realised, r.assumed, r.excess]),
        ['Total per fill', t.realised, t.assumed, t.excess],
      ],
    };
  });

  /** The 95 % interval of the excess ratio on the excess meter (live analysis only). */
  readonly ci = computed(() => {
    const d = this.data();
    if (d.excessRatioLower == null || d.excessRatioUpper == null) return null;
    const max = this.excessScale();
    return { lo: meterPct(d.excessRatioLower, max), hi: meterPct(d.excessRatioUpper, max) };
  });

  private readonly excessScale = computed(() => {
    const d = this.data();
    return Math.max(
      1,
      d.excessRatio ?? 0,
      d.excessRatioUpper ?? 0,
      d.thresholds?.excess.value ?? 0,
    );
  });

  readonly meters = computed<Meter[]>(() => {
    const d = this.data();
    const b = d.thresholds;
    const rows = materialityRows(d, b);
    return rows.map((m) => {
      if (m.key === 'excess') {
        const max = this.excessScale();
        return {
          ...m,
          fill: meterPct(d.excessRatio, max),
          tick: b ? meterPct(b.excess.value, max) : null,
          floorTick: null,
          floorText: null,
          source: b ? barSourceText(b.excess.source) : null,
        };
      }
      const v = m.key === 'fills' ? d.comparableFills : d.sessions;
      const bar = b ? (m.key === 'fills' ? b.fills.value : b.sessions.value) : null;
      const fl = m.key === 'fills' ? ENGINE_FLOOR.fills : ENGINE_FLOOR.sessions;
      const max = Math.max(v, bar ?? 0, fl) * 1.15 || 1;
      return {
        ...m,
        fill: meterPct(v, max),
        tick: bar !== null ? meterPct(bar, max) : null,
        floorTick: meterPct(fl, max),
        floorText: `engine floor ≥ ${fl} — ${v >= fl ? 'met' : 'not met'}`,
        source: b ? barSourceText(m.key === 'fills' ? b.fills.source : b.sessions.source) : null,
      };
    });
  });
}
