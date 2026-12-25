import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  num,
  shortSha,
  utcStamp,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  DOSSIER_AREA,
  RI_DEPLOYMENT,
  RI_QUESTION,
  countText,
  discoveryLinks,
  envelopeOf,
  evidenceTradesOf,
  figure,
  kvRows,
  machineJson,
  monthsToJudge,
  rFig,
  stringsOf,
  words,
} from '../../model/dossier-logic';
import type { StrategyAdmission } from '../../types/dossier.types';

/**
 * One admission record version (FR-X14): where the strategy came from, the hypothesis AS STATED (never invented), the
 * behaviour envelope it is judged against — every figure with its unit, "unknown" when the engine sent none (never 0) —,
 * what would reopen it, every evidence gap named and (detail) the gates and funding at admission as formatted tables,
 * raw JSON only behind "Machine-readable". A backfilled record was reconstructed after the fact from what was recorded
 * then.
 *
 * `summary` renders the version's own header, facts and hypothesis (off on the admission page, whose page shell says
 * them); `detail` adds gates and funding (detail-only documents).
 */
@Component({
  selector: 'app-sd-admission-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        margin: 0 0 8px;
        font-size: 13.5px;
        font-weight: 650;
      }
      .head a {
        color: var(--accent);
        text-decoration: underline; /* links in text look like links (WCAG 1.4.1) */
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .block {
        margin-top: 12px;
      }
      .block > h5 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .pad {
        padding: 10px 14px;
      }
      .pad-x {
        padding: 0 14px 10px;
      }
      .basis {
        margin: 0 0 6px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @let a = admission();
    <article
      [attr.aria-labelledby]="'sd-adm-h-' + a.id"
      [attr.data-testid]="'sd-admission-' + a.id"
    >
      @if (summary()) {
        <h4 class="head" [id]="'sd-adm-h-' + a.id">
          @if (link()) {
            <a [routerLink]="[area, 'admissions', a.id]">Version {{ a.version }}</a>
          } @else {
            <span>Version {{ a.version }}</span>
          }
          <rk-chip kind="fact" key="source" [label]="words(a.source)" size="sm" />
          <rk-chip [tone]="a.stage === 'Admitted' ? 'ok' : 'info'" [label]="a.stage" size="sm" />
          @if (a.backfilled) {
            <span data-testid="sd-adm-backfilled"
              ><rk-chip tone="warn" label="Backfilled" size="sm"
            /></span>
          }
        </h4>
        <blockquote class="sd-quote" [attr.data-testid]="'sd-adm-hypothesis-' + a.id">
          @if (a.hypothesis) {
            “{{ a.hypothesis }}”
            <cite>— {{ a.hypothesisSource }}</cite>
          } @else {
            <span class="sd-empty">Not stated by an author (none is invented).</span>
          }
        </blockquote>
        <div class="block">
          <rk-fact-grid [facts]="facts()" [columns]="4" />
        </div>
      } @else {
        <h4 class="sr-only" [id]="'sd-adm-h-' + a.id">Version {{ a.version }}</h4>
      }

      <div class="block" [attr.data-testid]="'sd-adm-envelope-' + a.id">
        <h5>Behaviour envelope</h5>
        @if (env(); as e) {
          <p class="basis">
            Judged against: <strong>{{ words(e.basis) }}</strong>
            @if (e.source) {
              <span class="muted"> · {{ e.source }}</span>
            }
            ·
            <span [attr.data-testid]="'sd-adm-evidence-' + a.id">{{
              count(trades().value, 'evidence trades', trades().reason)
            }}</span>
          </p>
          <rk-kpi-strip [kpis]="envKpis()" label="Behaviour envelope figures" />
          @if (!e.usable) {
            <p class="notice notice--warn" role="note">
              Not usable: a retirement review of this version can only say insufficient evidence.
            </p>
          }
        } @else {
          <p class="sd-empty"
            >No behaviour envelope recorded — a review can only say insufficient evidence.</p
          >
        }
      </div>

      @if (gaps().length) {
        <div class="block" [attr.data-testid]="'sd-adm-gaps-' + a.id">
          <h5>Evidence gaps ({{ gaps().length }})</h5>
          <ul class="sd-checklist" aria-label="Evidence gaps">
            @for (g of gaps(); track $index) {
              <li
                ><span class="g" aria-hidden="true">▲</span><span>{{ g }}</span></li
              >
            }
          </ul>
        </div>
      }
      @if (reopen().length) {
        <div class="block">
          <h5>Reopen when</h5>
          <ul class="sd-checklist neutral">
            @for (r of reopen(); track $index) {
              <li
                ><span class="g" aria-hidden="true">○</span><span>{{ r }}</span></li
              >
            }
          </ul>
        </div>
      }

      @if (detail() && (gates().length || funding().length)) {
        <div class="sd-pairs block">
          <rk-section
            title="Gates at admission"
            [count]="gates().length"
            countNoun="gates"
            [flush]="true"
          >
            @if (gates().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Gates at admission table"
              >
                <table class="rk-table">
                  <caption class="sr-only">Gates at admission</caption>
                  <thead>
                    <tr><th scope="col">Gate</th><th scope="col">Value</th></tr>
                  </thead>
                  <tbody>
                    @for (g of gates(); track g.label) {
                      <tr>
                        <th scope="row">{{ g.label }}</th>
                        <td>
                          {{ g.text }}
                          @for (l of g.links; track l.label) {
                            <a class="sd-sub" [routerLink]="l.route">{{ l.label }}</a>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="sd-empty pad">No gate recorded.</p>
            }
            <details class="sd-machine pad-x">
              <summary>Machine-readable</summary>
              <pre>{{ json(a.gates) }}</pre>
            </details>
          </rk-section>
          <rk-section
            title="Funding at admission"
            [count]="funding().length"
            countNoun="entries"
            [flush]="true"
          >
            @if (funding().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Funding at admission table"
              >
                <table class="rk-table">
                  <caption class="sr-only">Funding at admission</caption>
                  <thead>
                    <tr><th scope="col">Field</th><th scope="col">Value</th></tr>
                  </thead>
                  <tbody>
                    @for (f of funding(); track f.label) {
                      <tr>
                        <th scope="row">{{ f.label }}</th>
                        <td>
                          {{ f.text }}
                          @for (l of f.links; track l.label) {
                            <a class="sd-sub" [routerLink]="l.route">{{ l.label }}</a>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="sd-empty pad">No funding recorded.</p>
            }
            <details class="sd-machine pad-x">
              <summary>Machine-readable</summary>
              <pre>{{ json(a.funding) }}</pre>
            </details>
          </rk-section>
        </div>
      }
    </article>
  `,
})
export class SdAdmissionViewComponent {
  readonly admission = input.required<StrategyAdmission>();
  readonly link = input(true);
  readonly summary = input(true);
  readonly detail = input(false);
  readonly area = DOSSIER_AREA;
  readonly words = words;
  readonly json = machineJson;
  readonly count = countText;
  readonly env = computed(() => envelopeOf(this.admission()));
  readonly trades = computed(() => evidenceTradesOf(this.admission()));
  readonly discovery = computed(() => discoveryLinks(this.admission().discovery));
  readonly gaps = computed(() => stringsOf(this.admission().evidenceGaps));
  readonly reopen = computed(() => stringsOf(this.admission().reopenConditions));
  readonly gates = computed(() => kvRows(this.admission().gates));
  readonly funding = computed(() => kvRows(this.admission().funding));

  readonly facts = computed<RkFact[]>(() => {
    const a = this.admission();
    const lineage = a.lineageRootStrategyId && a.lineageRootStrategyId !== a.strategyId;
    return [
      { label: 'Source', value: a.sourceDetail || words(a.source) },
      {
        label: 'Admitted',
        value: a.admittedAtUtc ? utcStamp(a.admittedAtUtc) : null,
        empty: 'not admitted (candidate)',
      },
      ...(lineage
        ? [
            {
              label: 'Lineage root',
              value: `#${a.lineageRootStrategyId}`,
              route: ['/strategies', a.lineageRootStrategyId!],
            } as RkFact,
          ]
        : []),
      {
        label: 'Inherited trials',
        // Unknown is "unknown", never 0 (release fix).
        value:
          a.lineageTrialCount === null || a.lineageTrialCount === undefined
            ? null
            : num(a.lineageTrialCount),
        unit: 'trials',
        empty: a.lineageTrialCountReason ? `unknown — ${a.lineageTrialCountReason}` : 'unknown',
        hint: 'Trials of the lineage that count against the deflated-Sharpe / PBO gates.',
        testId: 'sd-adm-lineage-trials-' + a.id,
      },
      ...(a.researchHandoffId
        ? [
            {
              label: 'Research handoff',
              value: `#${a.researchHandoffId}`,
              route: [RI_DEPLOYMENT],
              testId: 'sd-adm-handoff-' + a.id,
            } as RkFact,
          ]
        : []),
      ...(a.researchQuestionId
        ? [
            {
              label: 'Research question',
              value: `#${a.researchQuestionId}`,
              route: [RI_QUESTION, a.researchQuestionId],
            } as RkFact,
          ]
        : []),
      ...this.discovery().map(
        (l) =>
          ({
            label: l.kind,
            value: l.label,
            route: l.route,
            testId: 'sd-adm-discovery-' + l.kind.toLowerCase().replace(/\s+/g, '-'),
          }) as RkFact,
      ),
      ...(a.rehabilitationId
        ? [
            {
              label: 'Rehabilitation',
              value: `#${a.rehabilitationId}`,
              route: [DOSSIER_AREA, 'rehabilitations', a.rehabilitationId],
            } as RkFact,
          ]
        : []),
      {
        label: 'Configuration',
        value: a.strategyConfigHash ? shortSha(a.strategyConfigHash) : null,
        mono: true,
        hint: a.strategyConfigHash ?? undefined,
        empty: 'not recorded',
      },
      { label: 'Builder', value: a.builderVersion, mono: true },
      { label: 'Known', value: utcStamp(a.knownAtUtc) },
    ];
  });

  readonly envKpis = computed<RkKpi[]>(() => {
    const e = this.env();
    if (!e) return [];
    const months = monthsToJudge(e);
    const unknown = (v: number | null, unit: string) => (v === null ? 'unknown' : rFig(v, unit));
    return [
      { label: 'Expected net', value: unknown(e.expectedNetRPerTrade, 'R'), caption: 'per trade' },
      { label: 'Spread of results', value: unknown(e.perTradeSdR, 'R'), caption: 'SD per trade' },
      {
        label: 'Registered range',
        value:
          e.registeredLow === null || e.registeredHigh === null
            ? 'unknown'
            : `${figure(e.registeredLow)} … ${figure(e.registeredHigh)} R`,
        caption: 'per trade',
      },
      { label: 'Drawdown bound', value: unknown(e.maxDrawdownR, 'R') },
      {
        label: 'Trades to judge',
        value: e.minTradesToJudge === null ? 'unknown' : num(e.minTradesToJudge),
        unit: e.minTradesToJudge === null ? undefined : 'trades',
        caption: 'minimum before a review can judge',
      },
      {
        label: 'Trades per month',
        value: e.tradesPerMonth === null ? 'unknown' : num(e.tradesPerMonth),
        unit: e.tradesPerMonth === null ? undefined : 'trades',
      },
      {
        label: 'Time to judge',
        value: months === null ? 'unknown' : `≈ ${num(months)}`,
        unit: months === null ? undefined : 'months',
        caption: 'derived: trades to judge ÷ trades per month',
      },
      {
        label: 'Evidence trades',
        // Unknown is "unknown", never 0 (release fix).
        value: this.trades().value === null ? 'unknown' : num(this.trades().value!),
        unit: this.trades().value === null ? undefined : 'trades',
        caption: this.trades().reason ?? 'behind the envelope',
      },
    ];
  });
}
