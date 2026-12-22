import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  CLASS_LABEL,
  CLASS_TONE,
  materialityRows,
  materialityVerdict,
  pctText,
  rateRows,
  reconcile,
} from '../../model/execution-logic';
import type {
  DivergenceComponent,
  DivergenceRate,
  MaterialityBars,
} from '../../types/execution.types';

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
}

/**
 * The exact cost decomposition of one strategy on one symbol (FR-X19): each component realised against assumed over the
 * comparable fills, their excess re-added EXACTLY (decimal) against realised − assumed per fill — the console's own check
 * beside the engine's — the materiality evidence against its bars, and the rejection / partial-fill RATES kept apart as
 * hypothetical (no actual fill; never part of the cost).
 */
@Component({
  selector: 'app-ei-decomposition',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let d = data();
    <section class="panel" aria-labelledby="ei-dec-verdict-h" data-testid="ei-dec-verdict">
      <h3 id="ei-dec-verdict-h">
        <span
          class="pill"
          [class]="'pill tone-' + (tone[d.classification] ?? 'muted')"
          data-testid="ei-dec-class"
          >{{ label[d.classification] ?? d.classification }}</span
        >
        @let v = verdict();
        @if (v.material === true) {
          <span class="pill tone-warn" data-testid="ei-dec-material">material</span>
        } @else if (v.material === false) {
          <span class="pill tone-muted" data-testid="ei-dec-material"
            >not material on these bars</span
          >
        }
        @if (d.persistent) {
          <span class="pill tone-info" data-testid="ei-dec-persistent">persistent</span>
        }
      </h3>
      @if (!v.fromTable) {
        <p class="small muted" data-testid="ei-dec-verdict-source">
          Materiality as the engine recorded it: the bars it was judged against were not recorded
          with this analysis.
        </p>
      } @else if (v.missed.length) {
        <p class="small" data-testid="ei-dec-verdict-source">
          Decided by the evidence below:
          @for (m of v.missed; track m.key; let last = $last) {
            {{ m.label.toLowerCase() }} {{ m.value }} against {{ m.bar }}{{ last ? '' : ';' }}
          }
          — not met.
        </p>
      }
      @if (v.disagrees) {
        <p class="small warn" role="note" data-testid="ei-dec-verdict-disagrees">
          The engine recorded this analysis as {{ d.material ? 'material' : 'not material' }}; on
          the bars shown with it the evidence says {{ v.material ? 'material' : 'not material' }}.
          The bars in effect now (and the engine's floors) are on the status page.
        </p>
      }
      <p>{{ d.reason }}</p>
      @if (d.dominant) {
        <p class="small">
          Dominant excess: <strong>{{ d.dominant }}</strong>
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="ei-dec-mat-h">
      <h3 id="ei-dec-mat-h">Materiality evidence</h3>
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Materiality evidence">
        <table class="tbl" data-testid="ei-dec-materiality">
          <caption class="sr-only">
            The evidence against its bars
          </caption>
          <thead>
            <tr>
              <th scope="col">Evidence</th>
              <th scope="col">Value</th>
              <th scope="col">Bar</th>
              <th scope="col">Met</th>
            </tr>
          </thead>
          <tbody>
            @for (m of materiality(); track m.key) {
              <tr [attr.data-testid]="'ei-dec-mat-' + m.key">
                <th scope="row">{{ m.label }}</th>
                <td>{{ m.value }}</td>
                <td>{{ m.bar }}</td>
                <td>{{ m.met === null ? 'unknown' : m.met ? 'yes' : 'no' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="small muted" data-testid="ei-dec-bars-note">
        @if (d.thresholds) {
          Bars: the ones this analysis used, with where each comes from.
        } @else {
          The bars were not recorded with this analysis (it predates them); the engine's verdict
          above is authoritative.
        }
        {{ d.decisions }} decision(s) in the window.
        @if (d.feedFlaggedExcessShare !== null) {
          {{ pct(d.feedFlaggedExcessShare) }} of the excess sits on feed-flagged chains.
        }
      </p>
    </section>

    <section class="panel" aria-labelledby="ei-dec-comp-h">
      <h3 id="ei-dec-comp-h">Cost per fill, by component</h3>
      @if (d.components.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Cost components">
          <table class="tbl" data-testid="ei-dec-components">
            <caption class="sr-only">
              Realised against assumed, mean per comparable fill (price units)
            </caption>
            <thead>
              <tr>
                <th scope="col">Component</th>
                <th scope="col">Fills</th>
                <th scope="col">Realised</th>
                <th scope="col">Assumed</th>
                <th scope="col">Excess</th>
                <th scope="col">Realised / assumed (R)</th>
                <th scope="col">Realised / assumed (pips)</th>
              </tr>
            </thead>
            <tbody>
              @for (c of d.components; track c.component) {
                <tr [attr.data-testid]="'ei-dec-comp-' + c.component">
                  <th scope="row">{{ c.component }}</th>
                  <td>{{ c.fills }}</td>
                  <td>{{ c.realisedMean }}</td>
                  <td>{{ c.assumedMean }}</td>
                  <td>{{ c.excessMean }}</td>
                  <td class="small">
                    {{ c.realisedMeanR ?? 'no stop' }} / {{ c.assumedMeanR ?? 'no stop' }}
                  </td>
                  <td class="small">
                    {{ c.realisedMeanPips ?? 'unknown' }} / {{ c.assumedMeanPips ?? 'unknown' }}
                  </td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total per fill</th>
                <td></td>
                <td>{{ d.realisedCostPerFill }}</td>
                <td>{{ d.assumedCostPerFill }}</td>
                <td>{{ recon().difference }}</td>
                <td colspan="2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p
          class="notice"
          [class]="'notice notice--' + (recon().exact ? 'ok' : 'bad')"
          role="status"
          data-testid="ei-dec-reconciliation"
        >
          <span>
            @if (recon().exact) {
              The components add up exactly: Σ excess {{ recon().sum }} = realised − assumed
              {{ recon().difference }}.
            } @else {
              The components do NOT add up: Σ excess {{ recon().sum }} ≠ realised − assumed
              {{ recon().difference }}.
            }
            @if (d.exactlyReconciled !== null) {
              The engine reports
              {{ d.exactlyReconciled ? 'exactly reconciled' : 'NOT reconciled' }}.
            }
          </span>
        </p>
      } @else {
        <p class="small">No comparable fill: no component could be measured on both sides.</p>
      }
    </section>

    <section class="panel" aria-labelledby="ei-dec-rates-h" data-testid="ei-dec-rates">
      <h3 id="ei-dec-rates-h">Rejections and partial fills (hypothetical)</h3>
      <p class="small muted" role="note">
        These have no actual fill: shown as rates beside the cost (the research assumed zero), never
        charged as an execution cost. The trades they would have been are hypothetical.
      </p>
      @if (rates().length) {
        <ul class="plain">
          @for (r of rates(); track r.component) {
            <li [attr.data-testid]="'ei-dec-rate-' + r.component">
              <strong>{{ r.label }}</strong>: {{ r.text }} · assumed {{ r.assumed }}
              <span class="pill tone-muted">hypothetical</span>
            </li>
          }
        </ul>
      } @else {
        <p class="small">No rate recorded.</p>
      }
    </section>

    @if (d.limitations.length) {
      <details class="panel">
        <summary>Data limitations ({{ d.limitations.length }})</summary>
        <ul class="plain">
          @for (l of d.limitations; track $index) {
            <li class="small">{{ l }}</li>
          }
        </ul>
      </details>
    }
  `,
})
export class EiDecompositionComponent {
  readonly data = input.required<DecompositionInput>();
  readonly tone = CLASS_TONE;
  readonly label = CLASS_LABEL;
  readonly pct = pctText;
  readonly recon = computed(() => {
    const d = this.data();
    return reconcile(
      d.components,
      d.realisedCostPerFill,
      d.assumedCostPerFill,
      d.exactlyReconciled,
    );
  });
  readonly verdict = computed(() => materialityVerdict(this.materiality(), this.data().material));
  readonly materiality = computed(() => materialityRows(this.data(), this.data().thresholds));
  readonly rates = computed(() => rateRows(this.data().rates));
}
