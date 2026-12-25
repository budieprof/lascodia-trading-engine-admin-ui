import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { RkChipComponent, num, utcStamp } from '@shared/components/research-kit';

import {
  REGIME_INTERPRETATION_METHODS,
  type RegimeInterpretation,
  type RegimeRecord,
} from '../../types/market.types';
import {
  METHOD_HELP,
  agreesState,
  methodLabel,
  parseDetails,
  pct,
  shortVersion,
} from '../../model/market-logic';
import { MiRegimeChipComponent } from '../mi-regime-chip/mi-regime-chip.component';

interface Column {
  readonly id: string;
  readonly head: string;
  readonly locked: boolean;
  readonly method: string | null;
  readonly regime: string | null;
  readonly confidence: string;
  readonly version: string;
  readonly versionFull: string;
  readonly window: string;
  readonly agrees: ReturnType<typeof agreesState> | null;
  readonly disagrees: boolean;
  readonly author: string;
  readonly known: string;
  readonly note: string | null;
  readonly hindsight: { label: string; value: string }[];
}

/**
 * The original and its later views SIDE BY SIDE (FR-X08): one column per view — "As recorded" first (locked: it never
 * changes, append-only), then each interpretation in `knownAtUtc` order — and one row per attribute so differences
 * line up. A disagreement is info-toned (a later view, not a failure). Hindsight details expand under the table.
 */
@Component({
  selector: 'mi-interpretation-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent, MiRegimeChipComponent],
  template: `
    <div
      class="rk-table-wrap"
      tabindex="0"
      role="region"
      aria-label="The original and later views table"
    >
      <table class="rk-table cmp" data-testid="mi-views">
        <caption class="sr-only"
          >One column per view; the first is the record as it was used</caption
        >
        <thead>
          <tr>
            <th scope="col">Attribute</th>
            @for (c of cols(); track c.id) {
              <th scope="col" [class.dis]="c.disagrees" [attr.data-testid]="'mi-view-' + c.id">
                @if (c.locked) {
                  <span aria-hidden="true">🔒</span> {{ c.head }}
                  <span class="lock">never changes (append-only)</span>
                } @else {
                  {{ c.head }}
                }
              </th>
            }
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Regime</th>
            @for (c of cols(); track c.id) {
              <td [class.dis]="c.disagrees"><mi-regime-chip [regime]="c.regime" size="sm" /></td>
            }
          </tr>
          <tr>
            <th scope="row">Confidence</th>
            @for (c of cols(); track c.id) {
              <td class="num" [class.dis]="c.disagrees">{{ c.confidence }}</td>
            }
          </tr>
          <tr>
            <th scope="row">Agrees with the record</th>
            @for (c of cols(); track c.id) {
              <td [class.dis]="c.disagrees" [attr.data-testid]="'mi-view-agrees-' + c.id">
                @if (c.agrees) {
                  <rk-chip [state]="c.agrees" size="sm" />
                } @else {
                  —
                }
              </td>
            }
          </tr>
          <tr>
            <th scope="row">Classifier version</th>
            @for (c of cols(); track c.id) {
              <td class="mono" [attr.title]="c.versionFull">{{ c.version }}</td>
            }
          </tr>
          <tr>
            <th scope="row">Window (UTC)</th>
            @for (c of cols(); track c.id) {
              <td>{{ c.window }}</td>
            }
          </tr>
          <tr>
            <th scope="row">Author</th>
            @for (c of cols(); track c.id) {
              <td class="mono">{{ c.author }}</td>
            }
          </tr>
          <tr>
            <th scope="row">Known at (UTC)</th>
            @for (c of cols(); track c.id) {
              <td>{{ c.known }}</td>
            }
          </tr>
          <tr>
            <th scope="row">Note</th>
            @for (c of cols(); track c.id) {
              <td class="note">{{ c.note ?? '—' }}</td>
            }
          </tr>
        </tbody>
      </table>
    </div>
    @for (c of cols(); track c.id) {
      @if (c.hindsight.length) {
        <details class="hs" [attr.data-testid]="'mi-view-details-' + c.id">
          <summary>{{ c.head }} — realised conditions</summary>
          <dl>
            @for (h of c.hindsight; track h.label) {
              <div
                ><dt>{{ h.label }}</dt
                ><dd>{{ h.value }}</dd></div
              >
            }
          </dl>
        </details>
      }
    }
    <div class="methods">
      @for (m of methods; track m) {
        <details>
          <summary>What “{{ m }}” means</summary>
          <p>{{ help[m] }}</p>
        </details>
      }
    </div>
  `,
  styles: [
    `
      .rk-table-wrap {
        overflow-x: auto;
      }
      .cmp th[scope='col'] {
        white-space: normal;
        min-width: 130px;
      }
      .dis {
        background: color-mix(in srgb, var(--rk-tone-info, #257de0) 9%, transparent);
      }
      .lock {
        display: block;
        font-size: 10px;
        font-weight: 500;
        text-transform: none;
        letter-spacing: 0;
        color: var(--text-secondary);
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .note {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        max-width: 320px;
      }
      .hs,
      .methods details {
        font-size: 12.5px;
        margin-top: 6px;
      }
      .hs dl {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 18px;
        margin: 6px 0 0;
      }
      .hs dt {
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
      }
      .hs dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
      }
      .methods {
        display: flex;
        flex-wrap: wrap;
        gap: 0 16px;
      }
      .methods p {
        margin: 4px 0;
        color: var(--text-secondary);
        max-width: 60ch;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class MiInterpretationGridComponent {
  readonly record = input.required<RegimeRecord>();
  readonly methods = REGIME_INTERPRETATION_METHODS;
  readonly help = METHOD_HELP;

  readonly cols = computed<Column[]>(() => {
    const r = this.record();
    const original: Column = {
      id: 'recorded',
      head: 'As recorded',
      locked: true,
      method: null,
      regime: r.regime,
      confidence: pct(r.confidence),
      version: shortVersion(r.classifierVersion),
      versionFull: r.classifierVersion,
      window: `at the decision · ${utcStamp(r.atUtc).replace(' UTC', '')}`,
      agrees: null,
      disagrees: false,
      author: 'the consumer',
      known: utcStamp(r.knownAtUtc).replace(' UTC', ''),
      note: r.effect,
      hindsight: [],
    };
    const later = [...(r.interpretations ?? [])]
      .sort((a, b) => a.knownAtUtc.localeCompare(b.knownAtUtc) || a.id - b.id)
      .map((i) => this.column(i));
    return [original, ...later];
  });

  private column(i: RegimeInterpretation): Column {
    const d = parseDetails(i.detailsJson);
    const hindsight =
      i.method === 'Hindsight' && d
        ? [
            { label: 'Bars', value: num(d.bars ?? null) },
            { label: 'Efficiency ratio', value: num(d.efficiencyRatio ?? null, 3) },
            { label: 'Volatility ratio', value: num(d.volatilityRatio ?? null, 3) },
            { label: 'Bearish share', value: pct(d.bearishShare) },
            { label: 'Horizon (bars)', value: num(d.horizonBars ?? null) },
            { label: 'Unscorable because', value: d.unscorableReason ?? '—' },
            { label: 'Rule', value: d.rule ?? '—' },
          ]
        : [];
    const win =
      i.windowFromUtc || i.windowToUtc
        ? `${utcStamp(i.windowFromUtc).replace(' UTC', '')} – ${utcStamp(i.windowToUtc).replace(' UTC', '')}`
        : 'not sent';
    const note =
      d?.note ??
      (i.method === 'Reclassified' || i.method === 'Revised'
        ? d
          ? `${num(d.bars ?? null)} bars, lookback ${num(d.lookback ?? null)}`
          : null
        : d
          ? null
          : 'details not sent or unreadable');
    return {
      id: String(i.id),
      head: `${methodLabel(i.method)} #${i.id}`,
      locked: false,
      method: i.method,
      regime: i.regime,
      confidence: pct(i.confidence),
      version: shortVersion(i.classifierVersion),
      versionFull: i.classifierVersion,
      window: win,
      agrees: agreesState(i.agreesWithRecord),
      disagrees: i.agreesWithRecord === false,
      author: i.author,
      known: utcStamp(i.knownAtUtc).replace(' UTC', ''),
      note,
      hindsight,
    };
  }
}
