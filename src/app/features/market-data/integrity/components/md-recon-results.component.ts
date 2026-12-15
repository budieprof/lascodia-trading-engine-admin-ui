import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

import { numText, prettyJson, severityTone } from '../md-integrity.logic';
import type { ReconciliationSymbol } from '../md-integrity.types';

/**
 * One reconciliation run's results per symbol (failed first within a symbol, as the engine orders them): passed or
 * failed, the worst severity, and — expanded — every check with its source, window, rows, value against threshold,
 * detail and figures. Used by the overview (latest run) and the run detail.
 */
@Component({
  selector: 'app-md-recon-results',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    @if (symbols().length === 0) {
      <p class="pad muted small">No check results in this run.</p>
    } @else {
      <div class="table-wrap">
        <table class="grid" data-testid="mdi-recon-symbols">
          <caption class="sr-only">
            {{
              caption()
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col">Result</th>
              <th scope="col" class="num">Checks</th>
              <th scope="col" class="num">Failed</th>
              <th scope="col">Worst</th>
              <th scope="col"><span class="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            @for (s of symbols(); track s.symbol) {
              <tr>
                <td>
                  <span class="ident">{{ s.symbol }}</span>
                </td>
                <td>
                  <span class="dot" [class]="s.passed ? 'ok' : sevTone(s.worstSeverity)">{{
                    s.passed ? 'Passed' : 'Failed'
                  }}</span>
                </td>
                <td class="num">{{ s.checks }}</td>
                <td class="num">{{ s.failed }}</td>
                <td>
                  @if (s.worstSeverity) {
                    <span class="chip" [class]="'chip ' + sevTone(s.worstSeverity)">{{
                      s.worstSeverity
                    }}</span>
                  } @else {
                    <span class="muted">—</span>
                  }
                </td>
                <td class="actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    [attr.aria-expanded]="open() === s.symbol"
                    [attr.aria-controls]="idPrefix() + s.symbol"
                    (click)="open.set(open() === s.symbol ? null : s.symbol)"
                  >
                    {{ open() === s.symbol ? 'Hide checks' : 'Checks' }}
                  </button>
                </td>
              </tr>
              @if (open() === s.symbol) {
                <tr class="detail" [id]="idPrefix() + s.symbol">
                  <td colspan="6">
                    <table class="grid" [attr.aria-label]="'Checks of ' + s.symbol">
                      <thead>
                        <tr>
                          <th scope="col">Check</th>
                          <th scope="col">Source</th>
                          <th scope="col">Window</th>
                          <th scope="col">Result</th>
                          <th scope="col" class="num">Rows</th>
                          <th scope="col" class="num">Value / threshold</th>
                          <th scope="col">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (r of s.results; track r.id) {
                          <tr>
                            <td class="mono">{{ r.check }}</td>
                            <td class="mono">{{ r.sourceId ?? '—' }}</td>
                            <td class="small">{{ r.window }}</td>
                            <td>
                              @if (r.passed) {
                                <span class="chip ok">passed</span>
                              } @else {
                                <span class="chip" [class]="'chip ' + sevTone(r.severity)">{{
                                  r.severity
                                }}</span>
                              }
                            </td>
                            <td class="num">{{ r.rowsChecked }}</td>
                            <td class="num">{{ num(r.value, 4) }} / {{ num(r.threshold, 4) }}</td>
                            <td class="small">
                              {{ r.detail ?? '' }}
                              @if (r.figuresJson) {
                                <details>
                                  <summary>Figures</summary>
                                  <pre class="json">{{ json(r.figuresJson) }}</pre>
                                </details>
                              }
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class MdReconResultsComponent {
  readonly symbols = input<readonly ReconciliationSymbol[]>([]);
  readonly caption = input('Reconciliation results per symbol');
  /** Distinguishes the ids of two instances on one page. */
  readonly idPrefix = input('mdi-res-');

  readonly open = signal<string | null>(null);

  protected readonly sevTone = severityTone;
  protected readonly num = numText;
  protected readonly json = prettyJson;
}
